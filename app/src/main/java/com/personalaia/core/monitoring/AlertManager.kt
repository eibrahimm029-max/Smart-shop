package com.personalaia.core.monitoring

import java.util.concurrent.ConcurrentHashMap

class AlertManager(private val cooldownMs: Long = 60_000L) {
    private val lastAlertAt = ConcurrentHashMap<String, Long>()
    private val history = mutableListOf<String>()

    fun notifyIfAllowed(serviceId: String, message: String, nowMs: Long = System.currentTimeMillis()): Boolean {
        val prev = lastAlertAt[serviceId] ?: 0L
        if (nowMs - prev < cooldownMs) return false
        lastAlertAt[serviceId] = nowMs
        history.add("[$serviceId] $message")
        return true
    }

    fun recentAlerts(): List<String> = history.toList()
}
