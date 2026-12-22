package com.personalaia.viewmodel

import com.personalaia.core.monitoring.AlertManager
import com.personalaia.core.monitoring.HealthStatus
import com.personalaia.core.monitoring.MonitoringEngine
import com.personalaia.core.monitoring.ServiceRegistry
import com.personalaia.core.monitoring.ServiceSnapshot
import com.personalaia.modules.OfflineAssistantModule

data class AgentUiState(
    val snapshots: List<ServiceSnapshot> = emptyList(),
    val lastReply: String = "অফলাইন মোডে প্রস্তুত",
    val alerts: List<String> = emptyList()
)

class AgentViewModel {
    private val registry = ServiceRegistry()
    private val engine = MonitoringEngine()
    private val alerts = AlertManager()
    private val assistant = OfflineAssistantModule()

    init {
        registry.register(assistant)
        engine.register(assistant)
    }

    suspend fun refreshHealth(): AgentUiState {
        val map = engine.runCycle()
        val list = map.values.sortedBy { it.serviceId }
        list.filter { it.status == HealthStatus.FAILED }.forEach {
            alerts.notifyIfAllowed(it.serviceId, it.reason ?: "Service failed")
        }
        return AgentUiState(
            snapshots = list,
            lastReply = assistant.lastMessage(),
            alerts = alerts.recentAlerts()
        )
    }

    fun submitPrompt(prompt: String): String = assistant.respond(prompt)
}

private fun OfflineAssistantModule.lastMessage(): String =
    "Local AI Engine: Ready (Offline-first)"
