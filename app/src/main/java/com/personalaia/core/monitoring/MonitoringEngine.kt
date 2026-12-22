package com.personalaia.core.monitoring

import java.util.concurrent.ConcurrentHashMap

class MonitoringEngine {
    private val services = mutableListOf<MonitoredService>()
    private val states = ConcurrentHashMap<String, ServiceSnapshot>()
    private val failureCounts = ConcurrentHashMap<String, Int>()

    fun register(service: MonitoredService) {
        services.add(service)
    }

    suspend fun runCycle(circuitThreshold: Int = 3): Map<String, ServiceSnapshot> {
        for (service in services) {
            val snap = try {
                service.checkHealth()
            } catch (e: Exception) {
                ServiceSnapshot(service.id, HealthStatus.FAILED, e.message ?: "Check error")
            }

            if (snap.status == HealthStatus.HEALTHY) {
                failureCounts[service.id] = 0
                states[service.id] = snap
            } else {
                val count = (failureCounts[service.id] ?: 0) + 1
                failureCounts[service.id] = count
                val recovered = if (count <= circuitThreshold) service.attemptRecovery() else false
                states[service.id] = snap.copy(
                    status = if (recovered) HealthStatus.RECOVERING else HealthStatus.FAILED,
                    usingFallback = !recovered && service.allowsFallback
                )
            }
        }
        return states.toMap()
    }
}
