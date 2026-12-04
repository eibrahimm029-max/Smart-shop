import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pg from "pg";
import dotenv from "dotenv";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 10000);
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const pool = process.env.DATABASE_URL
  ? new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false }
    })
  : null;

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      frameSrc: ["'self'", "blob:", "data:"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: []
    }
  }
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const limiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
app.use("/api/", limiter);

const memoryJobs = new Map();
const active = new Set();
let dbReady = false;

async function initDb() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS studio_jobs (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      stage TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      idea TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'bn',
      result_code TEXT,
      report TEXT NOT NULL DEFAULT '',
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS studio_jobs_created_idx ON studio_jobs(created_at DESC)");
  await pool.query("UPDATE studio_jobs SET status='queued', stage='Queued after server restart', updated_at=NOW() WHERE status='running'");
  dbReady = true;
}

async function getJob(id) {
  if (pool && dbReady) {
    const { rows } = await pool.query("SELECT * FROM studio_jobs WHERE id=$1", [id]);
    return rows[0] || null;
  }
  return memoryJobs.get(id) || null;
}
async function saveJob(job) {
  if (pool && dbReady) {
    await pool.query(`
      INSERT INTO studio_jobs(id,status,stage,progress,idea,language,result_code,report,error,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
      ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,stage=EXCLUDED.stage,
      progress=EXCLUDED.progress,result_code=EXCLUDED.result_code,report=EXCLUDED.report,
      error=EXCLUDED.error,updated_at=NOW()
    `, [job.id, job.status, job.stage, job.progress, job.idea, job.language, job.code || null, job.report || "", job.error || null]);
  } else {
    memoryJobs.set(job.id, job);
  }
}
async function patchJob(id, patch) {
  const job = await getJob(id);
  if (!job) return null;
  Object.assign(job, patch);
  await saveJob(job);
  return job;
}
function publicJob(j) {
  return {
    id: j.id, status: j.status, stage: j.stage, progress: j.progress,
    report: j.report || "", error: j.error || null,
    codeReady: Boolean(j.code || j.result_code),
    code: j.code || j.result_code || null,
    createdAt: j.created_at || j.createdAt || null
  };
}

async function gemini(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Server administrator has not configured GEMINI_API_KEY.");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 16000 }
    }),
    signal: AbortSignal.timeout(120000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.error?.message || `Gemini HTTP ${response.status}`;
    throw new Error(msg);
  }
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n");
  if (!text) throw new Error("Gemini returned an empty response.");
  return text;
}

function extractHtml(text) {
  const blocks = [...text.matchAll(/```(?:html)?\s*([\s\S]*?)```/gi)];
  for (const m of blocks) if (/<html[\s>]|<!doctype html/i.test(m[1])) return m[1].trim();
  const start = text.search(/<!doctype html|<html[\s>]/i);
  const end = text.toLowerCase().lastIndexOf("</html>");
  return start >= 0 && end > start ? text.slice(start, end + 7).trim() : "";
}
function staticAudit(code) {
  const checks = [
    [/eval\s*\(/i, "Potential eval() use"],
    [/new Function\s*\(/i, "Dynamic Function construction"],
    [/document\.write\s*\(/i, "document.write() use"],
    [/innerHTML\s*=/i, "Review innerHTML assignments for XSS"],
    [/http:\/\//i, "Non-HTTPS URL"],
    [/<img(?![^>]*alt=)[^>]*>/i, "Image without alt attribute"],
    [/TODO|FIXME/i, "TODO/FIXME marker"],
    [/<meta[^>]+name=["']viewport/i, "Viewport meta tag missing", true],
    [/<title>/i, "Page title missing", true]
  ];
  const issues = [];
  for (const [re, label, invert] of checks) {
    const found = re.test(code);
    if (invert ? !found : found) issues.push(label);
  }
  return issues;
}
const stages = [
  { name: "Research Agent", progress: 10 },
  { name: "Neural Design Agent", progress: 25 },
  { name: "Coding Agent", progress: 55 },
  { name: "Bug Hunter + AI Audit", progress: 75 },
  { name: "Security Agent", progress: 88 },
  { name: "QA + Master Brain", progress: 100 }
];

async function runPipeline(job) {
  if (active.has(job.id)) return;
  active.add(job.id);
  try {
    await patchJob(job.id, { status: "running", stage: stages[0].name, progress: 2 });
    const research = await gemini(`
You are the Research Agent in a multi-agent software engineering workflow.
Analyze this user software idea: ${job.idea}
Write a practical product brief: target users, user journeys, feature list, design direction,
accessibility, data needs and risks. Respond in ${job.language === "bn" ? "Bengali" : "the selected user language"}.
Do not claim live web research or verified market facts.
`);
    await patchJob(job.id, { stage: stages[1].name, progress: 20, report: "RESEARCH\n" + research });

    const design = await gemini(`
You are the Neural Design Agent. Create a concrete mobile-first UX and UI plan
for this product idea: ${job.idea}
Research brief: ${research}
Include navigation, screens, color tokens, responsive behavior and interaction states.
Respond in ${job.language === "bn" ? "Bengali" : "the selected user language"}.
`);
    await patchJob(job.id, { stage: stages[2].name, progress: 35, report: "RESEARCH\n" + research + "\n\nDESIGN\n" + design });

    const draft = await gemini(`
You are the Coding Agent. Build a complete, standalone, mobile-first HTML app.
USER IDEA: ${job.idea}
RESEARCH: ${research}
DESIGN: ${design}
Rules:
- Return the entire runnable document inside one \`\`\`html code block.
- Use HTML, CSS and vanilla JavaScript only.
- Every visible button must have a meaningful working action.
- Forms must validate and show user feedback.
- Use accessible labels, responsive layout, empty/loading/error states.
- Use localStorage only for non-sensitive demo preferences/data.
- Do not fake real payment, login, external API or backend integrations.
- Clearly label demo-only features where a backend is required.
- Do not include API keys, secrets, AdSense IDs or tracking code.
`);
    let code = extractHtml(draft);
    if (!code) throw new Error("Coding Agent did not return a complete HTML document.");
    await patchJob(job.id, { stage: stages[3].name, progress: 60 });

    const audit = await gemini(`
You are Bug Hunter and QA reviewer. Inspect this HTML for likely logic bugs,
dead buttons, unsafe DOM insertion, broken forms, mobile overflow and accessibility gaps.
Fix the issues and return the complete corrected HTML in one \`\`\`html block.
After the code, provide a concise report. Do not claim that you executed a browser test.
HTML:
${code}
`);
    const improved = extractHtml(audit);
    if (improved) code = improved;
    await patchJob(job.id, { stage: stages[4].name, progress: 78 });

    const issues = staticAudit(code);
    const securityReport = await gemini(`
You are the Security Agent. Review the following app code for frontend security risks:
XSS, unsafe HTML insertion, exposed secrets, unsafe external links, insecure URLs,
unsafe storage of credentials, and missing validation.
Return a concise risk report and recommended fixes. Do not claim penetration testing.
Code:
${code}
`);
    await patchJob(job.id, {
      stage: stages[5].name, progress: 90,
      report: "RESEARCH\n" + research + "\n\nDESIGN\n" + design +
        "\n\nAI AUDIT\n" + audit.replace(/```(?:html)?[\s\S]*?```/gi, "").trim() +
        "\n\nSTATIC SCAN\n" + (issues.length ? issues.map(x => "⚠ " + x).join("\n") : "No listed pattern detected.") +
        "\n\nSECURITY REVIEW\n" + securityReport
    });

    await patchJob(job.id, { status: "completed", stage: "Build complete", progress: 100, code });
  } catch (err) {
    await patchJob(job.id, { status: "failed", stage: "Build failed", error: err.message });
  } finally {
    active.delete(job.id);
  }
}

app.get("/api/health", async (_req, res) => {
  res.json({
    ok: true, service: "Autonomous AI Neural Studio v5.0",
    database: pool ? (dbReady ? "connected" : "connecting") : "memory-only",
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    model: MODEL,
    warning: pool ? null : "DATABASE_URL is not configured; jobs are not durable across restarts."
  });
});

app.get("/api/config", (_req, res) => {
  res.json({ model: MODEL, languages: ["bn","en","hi","ar","ur","es","fr","zh","ja"] });
});

app.post("/api/jobs", async (req, res) => {
  const idea = String(req.body?.idea || "").trim();
  const language = String(req.body?.language || "bn");
  if (idea.length < 8) return res.status(400).json({ error: "Please enter a more detailed software idea." });
  if (idea.length > 12000) return res.status(400).json({ error: "Idea is too long (maximum 12,000 characters)." });
  if (!["bn","en","hi","ar","ur","es","fr","zh","ja"].includes(language))
    return res.status(400).json({ error: "Unsupported language." });
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "Gemini API is not configured on the server." });

  const job = {
    id: crypto.randomUUID(), status: "queued", stage: "Queued", progress: 0,
    idea, language, code: null, report: "", error: null, createdAt: new Date().toISOString()
  };
  await saveJob(job);
  runPipeline(job);
  res.status(202).json({ job: publicJob(job) });
});

app.get("/api/jobs/:id", async (req, res) => {
  const job = await getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found." });
  res.json({ job: publicJob(job) });
});

app.post("/api/jobs/:id/cancel", async (req, res) => {
  const job = await getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found." });
  if (job.status === "queued") {
    await patchJob(job.id, { status: "cancelled", stage: "Cancelled by user" });
    return res.json({ ok: true });
  }
  res.status(409).json({ error: "A running Gemini request cannot be safely cancelled in this starter build." });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error." });
});

await initDb().catch(err => {
  console.error("Database initialization failed:", err.message);
  process.exit(1);
});
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Neural Studio v5.0 listening on ${PORT}`);
});
