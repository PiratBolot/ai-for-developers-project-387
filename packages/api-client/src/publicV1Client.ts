import {
  createPublicV1ClientContext,
  type PublicV1ClientContext,
  type PublicV1ClientOptions,
} from "./api/publicV1ClientContext.js";
import {
  createMeeting,
  CreateMeetingOptions,
  createMeetingType,
  CreateMeetingTypeOptions,
  getAvailability,
  GetAvailabilityOptions,
  listMeetings,
  ListMeetingsOptions,
  listMeetingTypes,
  ListMeetingTypesOptions,
  listSlots,
  ListSlotsOptions,
  replaceAvailability,
  ReplaceAvailabilityOptions,
} from "./api/publicV1ClientOperations.js";
import {
  Availability,
  CreateMeetingRequest,
  CreateMeetingTypeRequest,
} from "./models/models.js";

export class PublicV1Client {
  #context: PublicV1ClientContext
  constructor(
    endpoint: "http://localhost:8080/api/calendar" | "https://localhost/api/calendar" | string,
    options?: PublicV1ClientOptions,
  ) {
    this.#context = createPublicV1ClientContext(endpoint, options);

  }
  /**
   * Список Типов встреч, по названию asc; пустой список валиден (ADR-0005).
   *
   * @param {ListMeetingTypesOptions} [options]
   */
  async listMeetingTypes(options?: ListMeetingTypesOptions) {
    return listMeetingTypes(this.#context, options);
  };
  /**
   * Создание Типа встречи; id — серверный UUIDv7 (ADR-0005).
   *
   * @param {CreateMeetingTypeRequest} body
   * @param {CreateMeetingTypeOptions} [options]
   */
  async createMeetingType(
    body: CreateMeetingTypeRequest,
    options?: CreateMeetingTypeOptions,
  ) {
    return createMeetingType(this.#context, body, options);
  };
  /**
   * Слоты дня для Типа встречи: Доступность минус Встречи минус прошедшие
   * старты, Шаг стартов равен длительности типа (ADR-0001, ADR-0004, ADR-0006).
   * Вне Окна записи или в прошедшем дне — пустой starts (ADR-0004).
   *
   * @param {string} typeId
   * @param {string} date
   * @param {ListSlotsOptions} [options]
   */
  async listSlots(typeId: string, date: string, options?: ListSlotsOptions) {
    return listSlots(this.#context, typeId, date, options);
  };
  /**
   * Чтение Доступности: все семь дней обязательны, интервалы по возрастанию
   * начала (ADR-0002).
   *
   * @param {GetAvailabilityOptions} [options]
   */
  async getAvailability(options?: GetAvailabilityOptions) {
    return getAvailability(this.#context, options);
  };
  /**
   * Атомарная полная замена Доступности; 200 — каноническое сохранённое тело
   * (ADR-0002).
   *
   * @param {Availability} body
   * @param {ReplaceAvailabilityOptions} [options]
   */
  async replaceAvailability(
    body: Availability,
    options?: ReplaceAvailabilityOptions,
  ) {
    return replaceAvailability(this.#context, body, options);
  };
  /**
   * Подтверждение Записи Гостем: создание Встречи (GLOSSARY, ADR-0005,
   * ADR-0006). Конвейер проверок фиксирован: 400 — ошибки данных, 404 —
   * неизвестный Тип встречи, 422 — перевалидация Слота по актуальному «сейчас»,
   * Окну записи и сетке Доступности (ADR-0004), 409 — Конфликт занятости;
   * примыкание допустимо, пересечение ловит exclusion-констрейнт.
   *
   * @param {CreateMeetingRequest} body
   * @param {CreateMeetingOptions} [options]
   */
  async createMeeting(
    body: CreateMeetingRequest,
    options?: CreateMeetingOptions,
  ) {
    return createMeeting(this.#context, body, options);
  };
  /**
   * Предстоящие встречи (GLOSSARY): будущие Встречи всех Типов одним списком по
   * времени старта (ADR-0005) — время «как записано», смена Пояса календаря
   * существующие Встречи не пересчитывает (ADR-0007).
   *
   * @param {ListMeetingsOptions} [options]
   */
  async listMeetings(options?: ListMeetingsOptions) {
    return listMeetings(this.#context, options);
  }
}
