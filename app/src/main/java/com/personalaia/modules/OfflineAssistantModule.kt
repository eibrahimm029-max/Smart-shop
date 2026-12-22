package com.personalaia.modules

import com.personalaia.core.monitoring.HealthStatus
import com.personalaia.core.monitoring.MonitoredService
import com.personalaia.core.monitoring.ServiceSnapshot

class OfflineAssistantModule : MonitoredService {
    override val id: String = "offline_assistant"
    override val allowsFallback: Boolean = true

    override suspend fun checkHealth(): ServiceSnapshot =
        ServiceSnapshot(serviceId = id, status = HealthStatus.HEALTHY, usingFallback = true)

    override suspend fun attemptRecovery(): Boolean = true

    fun respond(prompt: String): String {
        val clean = prompt.trim()
        if (clean.isEmpty()) return "অফলাইন অ্যাসিস্ট্যান্ট প্রস্তুত। কোনো প্রশ্ন বা কমান্ড লিখুন।"
        return "অফলাইন মোডে প্রাপ্ত: \"$clean\" — লোকাল মনিটরিং সক্রিয় আছে।"
    }
}
