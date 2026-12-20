import { parse } from "uri-template";
import { PublicV1ClientContext } from "./publicV1ClientContext.js";
import { createRestError } from "../helpers/error.js";
import type { OperationOptions } from "../helpers/interfaces.js";
import {
  jsonArrayAvailabilityIntervalToApplicationTransform,
  jsonArrayFieldErrorToApplicationTransform,
  jsonArrayMeetingToApplicationTransform,
  jsonArrayMeetingTypeToApplicationTransform,
  jsonArrayStringToApplicationTransform,
  jsonArrayUtcDateTimeToApplicationTransform,
  jsonAvailabilityToApplicationTransform,
  jsonAvailabilityToTransportTransform,
  jsonCreateMeetingRequestToTransportTransform,
  jsonCreateMeetingTypeRequestToTransportTransform,
  jsonGuestToApplicationTransform,
  jsonMeetingTypeSummaryToApplicationTransform,
} from "../models/internal/serializers.js";
import {
  Availability,
  CreateMeetingRequest,
  CreateMeetingTypeRequest,
  type ErrorResponse,
  type Meeting,
  type MeetingType,
  type SlotsResponse,
} from "../models/models.js";

export interface ListMeetingTypesOptions extends OperationOptions {}
/**
 * Список Типов встреч, по названию asc; пустой список валиден (ADR-0005).
 *
 * @param {PublicV1ClientContext} client
 * @param {ListMeetingTypesOptions} [options]
 */
export async function listMeetingTypes(
  client: PublicV1ClientContext,
  options?: ListMeetingTypesOptions,
): Promise<Array<MeetingType>> {
  const path = parse("/public/v1/meeting-types").expand({});
  const httpRequestOptions = {
    headers: {},
  };
  const response = await client.pathUnchecked(path).get(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 200 && response.headers["content-type"]?.includes("application/json")) {
    return jsonArrayMeetingTypeToApplicationTransform(response.body)!;
  }
  throw createRestError(response);
}
;
export interface CreateMeetingTypeOptions extends OperationOptions {}
/**
 * Создание Типа встречи; id — серверный UUIDv7 (ADR-0005).
 *
 * @param {PublicV1ClientContext} client
 * @param {CreateMeetingTypeRequest} body
 * @param {CreateMeetingTypeOptions} [options]
 */
export async function createMeetingType(
  client: PublicV1ClientContext,
  body: CreateMeetingTypeRequest,
  options?: CreateMeetingTypeOptions,
): Promise<MeetingType | ErrorResponse> {
  const path = parse("/public/v1/meeting-types").expand({});
  const httpRequestOptions = {
    headers: {},body: jsonCreateMeetingTypeRequestToTransportTransform(body),
  };
  const response = await client.pathUnchecked(path).post(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 201 && response.headers["content-type"]?.includes("application/json")) {
    return {
      id: response.body.id,name: response.body.name,description: response.body.description,durationMinutes: response.body.durationMinutes
    }!;
  }
  if (+response.status === 400 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  throw createRestError(response);
}
;
export interface ListSlotsOptions extends OperationOptions {}
/**
 * Слоты дня для Типа встречи: Доступность минус Встречи минус прошедшие старты,
 * Шаг стартов равен длительности типа (ADR-0001, ADR-0004, ADR-0006). Вне Окна
 * записи или в прошедшем дне — пустой starts (ADR-0004).
 *
 * @param {PublicV1ClientContext} client
 * @param {string} typeId
 * @param {string} date
 * @param {ListSlotsOptions} [options]
 */
export async function listSlots(
  client: PublicV1ClientContext,
  typeId: string,
  date: string,
  options?: ListSlotsOptions,
): Promise<SlotsResponse | ErrorResponse | ErrorResponse> {
  const path = parse("/public/v1/meeting-types/{typeId}/slots{?date}").expand({
    typeId: typeId,
    date: date
  });
  const httpRequestOptions = {
    headers: {},
  };
  const response = await client.pathUnchecked(path).get(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 200 && response.headers["content-type"]?.includes("application/json")) {
    return {
      date: response.body.date,timezone: response.body.timezone,starts: jsonArrayStringToApplicationTransform(response.body.starts),startsAt: jsonArrayUtcDateTimeToApplicationTransform(response.body.startsAt)
    }!;
  }
  if (+response.status === 400 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  if (+response.status === 404 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  throw createRestError(response);
}
;
export interface GetAvailabilityOptions extends OperationOptions {}
/**
 * Чтение Доступности: все семь дней обязательны, интервалы по возрастанию
 * начала (ADR-0002).
 *
 * @param {PublicV1ClientContext} client
 * @param {GetAvailabilityOptions} [options]
 */
export async function getAvailability(
  client: PublicV1ClientContext,
  options?: GetAvailabilityOptions,
): Promise<Availability> {
  const path = parse("/public/v1/availability").expand({});
  const httpRequestOptions = {
    headers: {},
  };
  const response = await client.pathUnchecked(path).get(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 200 && response.headers["content-type"]?.includes("application/json")) {
    return jsonAvailabilityToApplicationTransform(response.body)!;
  }
  throw createRestError(response);
}
;
export interface ReplaceAvailabilityOptions extends OperationOptions {}
/**
 * Атомарная полная замена Доступности; 200 — каноническое сохранённое тело
 * (ADR-0002).
 *
 * @param {PublicV1ClientContext} client
 * @param {Availability} body
 * @param {ReplaceAvailabilityOptions} [options]
 */
export async function replaceAvailability(
  client: PublicV1ClientContext,
  body: Availability,
  options?: ReplaceAvailabilityOptions,
): Promise<Availability | ErrorResponse> {
  const path = parse("/public/v1/availability").expand({});
  const httpRequestOptions = {
    headers: {},body: jsonAvailabilityToTransportTransform(body),
  };
  const response = await client.pathUnchecked(path).put(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 200 && response.headers["content-type"]?.includes("application/json")) {
    return {
      timezone: response.body.timezone,monday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.monday),tuesday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.tuesday),wednesday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.wednesday),thursday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.thursday),friday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.friday),saturday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.saturday),sunday: jsonArrayAvailabilityIntervalToApplicationTransform(response.body.sunday)
    }!;
  }
  if (+response.status === 400 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  throw createRestError(response);
}
;
export interface CreateMeetingOptions extends OperationOptions {}
/**
 * Подтверждение Записи Гостем: создание Встречи (GLOSSARY, ADR-0005, ADR-0006).
 * Конвейер проверок фиксирован: 400 — ошибки данных, 404 — неизвестный Тип
 * встречи, 422 — перевалидация Слота по актуальному «сейчас», Окну записи и
 * сетке Доступности (ADR-0004), 409 — Конфликт занятости; примыкание допустимо,
 * пересечение ловит exclusion-констрейнт.
 *
 * @param {PublicV1ClientContext} client
 * @param {CreateMeetingRequest} body
 * @param {CreateMeetingOptions} [options]
 */
export async function createMeeting(
  client: PublicV1ClientContext,
  body: CreateMeetingRequest,
  options?: CreateMeetingOptions,
): Promise<Meeting | ErrorResponse | ErrorResponse | ErrorResponse | ErrorResponse> {
  const path = parse("/public/v1/meetings").expand({});
  const httpRequestOptions = {
    headers: {},body: jsonCreateMeetingRequestToTransportTransform(body),
  };
  const response = await client.pathUnchecked(path).post(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 201 && response.headers["content-type"]?.includes("application/json")) {
    return {
      id: response.body.id,meetingType: jsonMeetingTypeSummaryToApplicationTransform(response.body.meetingType),date: response.body.date,startTime: response.body.startTime,endTime: response.body.endTime,guest: jsonGuestToApplicationTransform(response.body.guest)
    }!;
  }
  if (+response.status === 400 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  if (+response.status === 404 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  if (+response.status === 422 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  if (+response.status === 409 && response.headers["content-type"]?.includes("application/json")) {
    return {
      code: response.body.code,message: response.body.message,errors: jsonArrayFieldErrorToApplicationTransform(response.body.errors)
    }!;
  }
  throw createRestError(response);
}
;
export interface ListMeetingsOptions extends OperationOptions {}
/**
 * Предстоящие встречи (GLOSSARY): будущие Встречи всех Типов одним списком по
 * времени старта (ADR-0005) — время «как записано», смена Пояса календаря
 * существующие Встречи не пересчитывает (ADR-0007).
 *
 * @param {PublicV1ClientContext} client
 * @param {ListMeetingsOptions} [options]
 */
export async function listMeetings(
  client: PublicV1ClientContext,
  options?: ListMeetingsOptions,
): Promise<Array<Meeting>> {
  const path = parse("/public/v1/meetings").expand({});
  const httpRequestOptions = {
    headers: {},
  };
  const response = await client.pathUnchecked(path).get(httpRequestOptions);


  if (typeof options?.operationOptions?.onResponse === "function") {
    options?.operationOptions?.onResponse(response);
  }
  if (+response.status === 200 && response.headers["content-type"]?.includes("application/json")) {
    return jsonArrayMeetingToApplicationTransform(response.body)!;
  }
  throw createRestError(response);
}
;
