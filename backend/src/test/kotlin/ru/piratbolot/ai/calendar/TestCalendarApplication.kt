package ru.piratbolot.ai.calendar

import org.springframework.boot.fromApplication
import org.springframework.boot.with

fun main(args: Array<String>) {
    fromApplication<CalendarApplication>().with(TestcontainersConfiguration::class).run(*args)
}
