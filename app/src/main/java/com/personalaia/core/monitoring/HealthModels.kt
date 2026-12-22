package com.personalaia.core.monitoring

enum class HealthStatus {
    HEALTHY,
    DEGRADED,
    FAILED,
    RECOVERING
}

data class ServiceSnapshot(
    val serviceId: String,
    val status: HealthStatus,
    val reason: String? = null,
    val usingFallback: Boolean = false,
    val updatedAtEpochMs: Long = System.currentTimeMillis()
)

interface MonitoredService {
    val id: String
    val allowsFallback: Boolean
    suspend fun checkHealth(): ServiceSnapshot
    suspend fun attemptRecovery(): Boolean
}
