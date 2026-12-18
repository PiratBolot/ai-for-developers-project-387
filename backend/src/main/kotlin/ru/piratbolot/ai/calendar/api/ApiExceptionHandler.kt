package ru.piratbolot.ai.calendar.api

import org.slf4j.LoggerFactory
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.HttpMediaTypeNotAcceptableException
import org.springframework.web.HttpMediaTypeNotSupportedException
import org.springframework.web.HttpRequestMethodNotSupportedException
import org.springframework.web.bind.MissingServletRequestParameterException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.context.request.WebRequest
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException
import org.springframework.web.multipart.MultipartException
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler
import org.springframework.web.servlet.resource.NoResourceFoundException

/**
 * Единый обработчик ошибок (ADR-0005): любой ответ с ошибкой уходит клиенту
 * одним конвертом { code, message, errors? } поверх application/json.
 *
 * Наследует ResponseEntityExceptionHandler: у исключений фреймворка остаются их
 * стандартные коды (405 — не тот метод, 406 — неподдающийся Accept, 415 — не тот
 * Content-Type, 404 — нет ресурса), но телом вместо пустоты или ProblemDetail
 * становится конверт. Слепой catch-all на всё превращал бы эти ситуации в 5xx.
 * Исключения, которые родитель уже обрабатывает сам (не читаемое тело, кривой
 * или отсутствующий параметр), не дублируются @ExceptionHandler'ом — их конверты
 * собираются в handleExceptionInternal, иначе контекст не поднимается из-за
 * дублирования маппинга.
 */
@RestControllerAdvice
class ApiExceptionHandler : ResponseEntityExceptionHandler() {
    private val logger = LoggerFactory.getLogger(ApiExceptionHandler::class.java)

    @ExceptionHandler(InvalidRequestException::class)
    fun handleInvalidRequest(exception: InvalidRequestException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .badRequest()
            .body(
                ApiErrorResponse(
                    exception.code,
                    exception.message ?: "",
                    exception.errors.ifEmpty { null },
                ),
            )

    /** Ресурс не найден — 404 по конверту (ADR-0005): неизвестный Тип встречи. */
    @ExceptionHandler(NotFoundException::class)
    fun handleNotFound(exception: NotFoundException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .status(HttpStatus.NOT_FOUND)
            .body(ApiErrorResponse(exception.code, exception.message ?: ""))

    /** Перевалидация Слота на POST — 422 по конверту (ADR-0004, ADR-0005). */
    @ExceptionHandler(SlotRevalidationException::class)
    fun handleSlotRevalidation(exception: SlotRevalidationException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .status(HttpStatus.UNPROCESSABLE_ENTITY)
            .body(ApiErrorResponse(exception.code, exception.message ?: ""))

    /** Конфликт занятости — 409 slot_conflict без errors[] (ADR-0006). */
    @ExceptionHandler(SlotConflictException::class)
    fun handleSlotConflict(exception: SlotConflictException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .status(HttpStatus.CONFLICT)
            .body(ApiErrorResponse("slot_conflict", exception.message ?: ""))

    /** multipart без boundary и прочий нечитаемый multipart — тот же 415, что у иного чужого Content-Type. */
    @ExceptionHandler(MultipartException::class)
    fun handleMultipart(): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .status(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
            .body(ApiErrorResponse("unsupported_media_type", "Content-Type запроса не поддерживается"))

    /**
     * Кусок строки запроса без имени («=value») Tomcat отвергает при разборе
     * параметров — по контракту это ошибка данных 400 (ADR-0005), а не 5xx.
     *
     * Тип — внутренность встроенного Tomcat, а не Spring и не домен: зависимость
     * содержится в этой единственной полностью квалифицированной ссылке, чтобы
     * томкатовский класс не стоял в import'ах рядом с исключениями проекта.
     */
    @ExceptionHandler(org.apache.tomcat.util.http.InvalidParameterException::class)
    fun handleInvalidParameter(): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .badRequest()
            .body(ApiErrorResponse("bad_request", "Строка запроса задана неверно"))

    @ExceptionHandler(Exception::class)
    fun handleUnexpected(exception: Exception): ResponseEntity<ApiErrorResponse> {
        logger.error("Неожиданная ошибка сервиса", exception)
        return ResponseEntity
            .internalServerError()
            .body(ApiErrorResponse("internal_error", "Внутренняя ошибка сервиса"))
    }

    override fun handleExceptionInternal(
        exception: Exception,
        body: Any?,
        headers: HttpHeaders,
        statusCode: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any> {
        val error: ApiErrorResponse =
            when (exception) {
                // Кривое значение параметра пути или запроса — ошибка данных 400 (ADR-0005).
                is MethodArgumentTypeMismatchException ->
                    ApiErrorResponse(
                        "validation_failed",
                        "Параметр «${exception.name}» указан неверно",
                        listOf(
                            ApiFieldError(
                                exception.name,
                                "invalid",
                                "Значение параметра не соответствует формату",
                            ),
                        ),
                    )
                // Отсутствующий обязательный параметр запроса — ошибка данных 400 (ADR-0005).
                is MissingServletRequestParameterException ->
                    ApiErrorResponse(
                        "validation_failed",
                        "Параметр «${exception.parameterName}» обязателен",
                        listOf(ApiFieldError(exception.parameterName, "missing", "Параметр обязателен")),
                    )
                else -> ApiErrorResponse(code(exception), message(exception))
            }
        return ResponseEntity.status(statusCode).headers(headers).body(error)
    }

    /** Машинный код конверта для исключений фреймворка (ADR-0005). */
    private fun code(exception: Exception): String =
        when (exception) {
            is HttpMessageNotReadableException -> "malformed_json"
            is HttpRequestMethodNotSupportedException -> "method_not_allowed"
            is HttpMediaTypeNotAcceptableException -> "not_acceptable"
            is HttpMediaTypeNotSupportedException -> "unsupported_media_type"
            is NoResourceFoundException -> "not_found"
            else -> "bad_request"
        }

    /** Человекочитаемое сообщение конверта для исключений фреймворка. */
    private fun message(exception: Exception): String =
        when (exception) {
            is HttpMessageNotReadableException -> "Тело запроса — некорректный JSON"
            is HttpRequestMethodNotSupportedException -> "Метод не поддерживается для этого ресурса"
            is HttpMediaTypeNotAcceptableException -> "Сервер не может отдать ответ в запрошенном формате"
            is HttpMediaTypeNotSupportedException -> "Content-Type запроса не поддерживается"
            is NoResourceFoundException -> "Ресурс не найден"
            else -> "Запрос задан неверно"
        }
}
