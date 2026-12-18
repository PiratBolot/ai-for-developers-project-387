package ru.piratbolot.ai.calendar.support

import java.security.SecureRandom
import java.util.UUID

/**
 * Генератор UUIDv7 (RFC 9562): 48 бит Unix-ms + случайные биты.
 * Генерация — в приложении: postgres:16 не умеет uuidv7(), а со Spring Data
 * JDBC проще присвоить id до insert (ADR-0005).
 */
object UuidV7 {
    private val random = SecureRandom()

    fun generate(): UUID {
        val timestamp = System.currentTimeMillis() and 0xFFFF_FFFF_FFFFL
        val bytes = ByteArray(8)
        random.nextBytes(bytes)
        var randA = 0L
        for (index in 0..1) randA = (randA shl 8) or (bytes[index].toLong() and 0xFF)
        // msb: [48 бит времени][4 бита версии = 0111][12 случайных бит]
        val msb = (timestamp shl 16) or (0x7L shl 12) or (randA and 0xFFFL)
        var lsb = 0L
        for (index in 2..7) lsb = (lsb shl 8) or (bytes[index].toLong() and 0xFF)
        // lsb: [2 бита варианта = 10][62 случайных бита]
        lsb = (lsb and 0x3FFF_FFFF_FFFF_FFFFL) or Long.MIN_VALUE
        return UUID(msb, lsb)
    }
}
