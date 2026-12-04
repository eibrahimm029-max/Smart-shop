# Autonomous AI Neural Studio v5.1 — Frontend Demo + Recovery

This package is prepared for a mobile-first GitHub review. The dashboard opens in **Frontend Demo Mode**. It does not send Gemini requests until a secure backend is connected.

## What works in this stage
- VIP-style responsive dashboard and multilingual UI selector.
- Project idea entry and local draft saving.
- IndexedDB auto-save in the current browser/device, with a localStorage fallback.
- Full JSON backup download and restore from a selected backup file.
- Restores the project idea, language, generated HTML (if any), latest job snapshot, saved draft list and activity logs.
- Generated HTML copy/download and restricted iframe preview when code is present.
- Backend files remain in the package as the future integration foundation.

## Important data-safety limits
- Browser auto-save is local to that browser profile and device. Clearing browser/site data, uninstalling the browser, losing the phone, or switching devices can remove local data.
- Use **Download Full Backup** regularly and keep the JSON file somewhere separate (phone storage, computer, or private cloud drive). Test **Restore Backup** with a copy before relying on it.
- Do not store Gemini API keys, passwords, or other secrets in this frontend backup. API keys must be placed only in backend environment variables after the backend is connected.
- This frontend backup cannot preserve server-side database records, files hosted on a server, or a running AI job. Those need database/object-storage backup once backend services are enabled.
- A browser crash can only recover changes that were successfully saved before the crash; no client-side system can guarantee recovery of unsaved data or data on a lost device.

## Demo mode behavior
The **Start Neural Build** button saves the idea as a local draft and clearly reports that a secure backend is required. It does not display fake AI progress and does not claim that Gemini agents ran.

## Future backend integration
`server.js`, `package.json`, `render.yaml`, and `.env.example` are retained as the backend foundation. The frontend currently sets `BACKEND_ENABLED=false`. When the backend is ready, the integration package should be updated and tested so that the frontend calls the backend API. Do not expose `GEMINI_API_KEY` in `public/index.html`, browser storage, or GitHub source.

## Local run
You can open `public/index.html` directly for the frontend review. For backend work later:

```bash
npm install
npm start
```

Set `GEMINI_API_KEY` only in the server environment. Optional PostgreSQL persistence uses `DATABASE_URL` as documented in `server.js`.

## Not yet implemented
- Real Gemini agent execution in this frontend-only stage.
- Remote cloud backup / cross-device sync.
- Database backup/restore automation.
- A real WAF/firewall, penetration testing, malware scanning, or sandboxed execution.
- AdSense integration and publishing workflow.
