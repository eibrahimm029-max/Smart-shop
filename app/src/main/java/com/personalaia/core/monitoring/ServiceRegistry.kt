package com.personalaia.core.monitoring

import java.util.concurrent.ConcurrentHashMap

class ServiceRegistry {
    private val services = ConcurrentHashMap<String, MonitoredService>()

    fun register(service: MonitoredService) {
        services[service.id] = service
    }

    fun get(id: String): MonitoredService? = services[id]

    fun all(): List<MonitoredService> = services.values.toList()
}
