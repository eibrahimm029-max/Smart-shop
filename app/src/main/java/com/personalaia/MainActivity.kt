package com.personalaia

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.personalaia.viewmodel.AgentUiState
import com.personalaia.viewmodel.AgentViewModel
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val viewModel = AgentViewModel()
        setContent {
            Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                AgentDashboard(viewModel)
            }
        }
    }
}

@Composable
private fun AgentDashboard(viewModel: AgentViewModel) {
    val scope = rememberCoroutineScope()
    var uiState by remember { mutableStateOf(AgentUiState()) }
    var prompt by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        uiState = viewModel.refreshHealth()
    }

    Column(
        modifier = Modifier.padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("PersonalAIAgent", style = MaterialTheme.typography.headlineMedium)
        Text("Status: ${uiState.lastReply}")
        uiState.snapshots.forEach { snap ->
            Text("${snap.serviceId}: ${snap.status} (fallback=${snap.usingFallback})")
        }
        OutlinedTextField(
            value = prompt,
            onValueChange = { prompt = it },
            label = { Text("Command / Question") }
        )
        Button(onClick = {
            val reply = viewModel.submitPrompt(prompt)
            uiState = uiState.copy(lastReply = reply)
            scope.launch { uiState = viewModel.refreshHealth().copy(lastReply = reply) }
        }) {
            Text("Run Offline")
        }
    }
}
