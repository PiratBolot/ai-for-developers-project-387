package ru.piratbolot.ai.calendar.support

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import java.time.Clock

/**
 * Серверные часы (ADR-0004): единый источник «сейчас» при вычислении Слотов.
 * Пояс сервера не участвует — сравниваются мгновения.
 */
@Configuration
class ClockConfig {
    @Bean
    fun clock(): Clock = Clock.systemUTC()
}
