package ru.piratbolot.ai.calendar.api

import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import tools.jackson.databind.cfg.CoercionAction
import tools.jackson.databind.cfg.CoercionInputShape

/**
 * Строгие типы на проводе (ADR-0005): контракт декларирует JSON-типы явно —
 * строка это строка, длительность это целое. Jackson по умолчанию коэрсит
 * скаляры («30» → 30, 42 → "42", 30.5 → 30, true → "true") и молча принимает
 * типово-невалидное тело с кодом успеха. По контракту такие запросы —
 * ошибки данных, поэтому коэрсии скаляров отключены: ответ — 400 конвертом.
 */
@Configuration(proxyBeanMethods = false)
class StrictJacksonConfig {
    @Bean
    fun strictScalarCoercion(): JsonMapperBuilderCustomizer =
        JsonMapperBuilderCustomizer { builder ->
            // Строки принимают только JSON-строки.
            builder.withCoercionConfig(String::class.java) { coercion ->
                coercion
                    .setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                    .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                    .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
            }
            // Целые принимают только JSON-целые.
            for (number in intTargets) {
                builder.withCoercionConfig(number) { coercion ->
                    coercion
                        .setCoercion(CoercionInputShape.String, CoercionAction.Fail)
                        .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                        .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
                }
            }
        }

    private companion object {
        /** Boxed и примитивные виды целых, которые задействует контракт (int32). */
        val intTargets =
            listOfNotNull(
                Int::class.javaObjectType,
                Int::class.javaPrimitiveType,
                Long::class.javaObjectType,
                Long::class.javaPrimitiveType,
            )
    }
}
