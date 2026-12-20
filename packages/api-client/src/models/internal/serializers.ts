import type {
  Availability,
  AvailabilityInterval,
  CreateMeetingRequest,
  CreateMeetingTypeRequest,
  ErrorResponse,
  FieldError,
  Guest,
  Meeting,
  MeetingType,
  MeetingTypeSummary,
  SlotsResponse,
} from "../models.js";

export function decodeBase64(value: string): Uint8Array | undefined {
  if(!value) {
    return value as any;
  }
  // Normalize Base64URL to Base64
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(value.length + (4 - (value.length % 4)) % 4, '=');

  return new Uint8Array(Buffer.from(base64, 'base64'));
}export function encodeUint8Array(
  value: Uint8Array | undefined | null,
  encoding: BufferEncoding,
): string | undefined {
  if (!value) {
    return value as any;
  }
  return Buffer.from(value).toString(encoding);
}export function dateDeserializer(date?: string | null): Date {
  if (!date) {
    return date as any;
  }

  return new Date(date);
}export function dateRfc7231Deserializer(date?: string | null): Date {
  if (!date) {
    return date as any;
  }

  return new Date(date);
}export function dateRfc3339Serializer(date?: Date | null): string {
  if (!date) {
    return date as any
  }

  return date.toISOString();
}export function dateRfc7231Serializer(date?: Date | null): string {
  if (!date) {
    return date as any;
  }

  return date.toUTCString();
}export function dateUnixTimestampSerializer(date?: Date | null): number {
  if (!date) {
    return date as any;
  }

  return Math.floor(date.getTime() / 1000);
}export function dateUnixTimestampDeserializer(date?: number | null): Date {
  if (!date) {
    return date as any;
  }

  return new Date(date * 1000);
}export function createMeetingTypePayloadToTransport(
  payload: CreateMeetingTypeRequest,
) {
  return jsonCreateMeetingTypeRequestToTransportTransform(payload)!;
}export function replaceAvailabilityPayloadToTransport(payload: Availability) {
  return jsonAvailabilityToTransportTransform(payload)!;
}export function createMeetingPayloadToTransport(
  payload: CreateMeetingRequest,
) {
  return jsonCreateMeetingRequestToTransportTransform(payload)!;
}export function jsonArrayMeetingTypeToTransportTransform(
  items_?: Array<MeetingType> | null,
): any {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonMeetingTypeToTransportTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayMeetingTypeToApplicationTransform(
  items_?: any,
): Array<MeetingType> {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonMeetingTypeToApplicationTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonMeetingTypeToTransportTransform(
  input_?: MeetingType | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    id: input_.id,name: input_.name,description: input_.description,durationMinutes: input_.durationMinutes
  }!;
}export function jsonMeetingTypeToApplicationTransform(
  input_?: any,
): MeetingType {
  if(!input_) {
    return input_ as any;
  }
    return {
    id: input_.id,name: input_.name,description: input_.description,durationMinutes: input_.durationMinutes
  }!;
}export function jsonCreateMeetingTypeRequestToTransportTransform(
  input_?: CreateMeetingTypeRequest | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    name: input_.name,description: input_.description,durationMinutes: input_.durationMinutes
  }!;
}export function jsonCreateMeetingTypeRequestToApplicationTransform(
  input_?: any,
): CreateMeetingTypeRequest {
  if(!input_) {
    return input_ as any;
  }
    return {
    name: input_.name,description: input_.description,durationMinutes: input_.durationMinutes
  }!;
}export function jsonErrorResponseToTransportTransform(
  input_?: ErrorResponse | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    code: input_.code,message: input_.message,errors: jsonArrayFieldErrorToTransportTransform(input_.errors)
  }!;
}export function jsonErrorResponseToApplicationTransform(
  input_?: any,
): ErrorResponse {
  if(!input_) {
    return input_ as any;
  }
    return {
    code: input_.code,message: input_.message,errors: jsonArrayFieldErrorToApplicationTransform(input_.errors)
  }!;
}export function jsonArrayFieldErrorToTransportTransform(
  items_?: Array<FieldError> | null,
): any {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonFieldErrorToTransportTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayFieldErrorToApplicationTransform(
  items_?: any,
): Array<FieldError> {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonFieldErrorToApplicationTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonFieldErrorToTransportTransform(
  input_?: FieldError | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    field: input_.field,code: input_.code,message: input_.message
  }!;
}export function jsonFieldErrorToApplicationTransform(
  input_?: any,
): FieldError {
  if(!input_) {
    return input_ as any;
  }
    return {
    field: input_.field,code: input_.code,message: input_.message
  }!;
}export function jsonSlotsResponseToTransportTransform(
  input_?: SlotsResponse | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    date: input_.date,timezone: input_.timezone,starts: jsonArrayStringToTransportTransform(input_.starts),startsAt: jsonArrayUtcDateTimeToTransportTransform(input_.startsAt)
  }!;
}export function jsonSlotsResponseToApplicationTransform(
  input_?: any,
): SlotsResponse {
  if(!input_) {
    return input_ as any;
  }
    return {
    date: input_.date,timezone: input_.timezone,starts: jsonArrayStringToApplicationTransform(input_.starts),startsAt: jsonArrayUtcDateTimeToApplicationTransform(input_.startsAt)
  }!;
}export function jsonArrayStringToTransportTransform(
  items_?: Array<string> | null,
): any {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = item as any;
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayStringToApplicationTransform(
  items_?: any,
): Array<string> {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = item as any;
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayUtcDateTimeToTransportTransform(
  items_?: Array<Date> | null,
): any {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = dateRfc3339Serializer(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayUtcDateTimeToApplicationTransform(
  items_?: any,
): Array<Date> {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = dateDeserializer(item as any)!;
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonAvailabilityToTransportTransform(
  input_?: Availability | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    timezone: input_.timezone,monday: jsonArrayAvailabilityIntervalToTransportTransform(input_.monday),tuesday: jsonArrayAvailabilityIntervalToTransportTransform(input_.tuesday),wednesday: jsonArrayAvailabilityIntervalToTransportTransform(input_.wednesday),thursday: jsonArrayAvailabilityIntervalToTransportTransform(input_.thursday),friday: jsonArrayAvailabilityIntervalToTransportTransform(input_.friday),saturday: jsonArrayAvailabilityIntervalToTransportTransform(input_.saturday),sunday: jsonArrayAvailabilityIntervalToTransportTransform(input_.sunday)
  }!;
}export function jsonAvailabilityToApplicationTransform(
  input_?: any,
): Availability {
  if(!input_) {
    return input_ as any;
  }
    return {
    timezone: input_.timezone,monday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.monday),tuesday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.tuesday),wednesday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.wednesday),thursday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.thursday),friday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.friday),saturday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.saturday),sunday: jsonArrayAvailabilityIntervalToApplicationTransform(input_.sunday)
  }!;
}export function jsonArrayAvailabilityIntervalToTransportTransform(
  items_?: Array<AvailabilityInterval> | null,
): any {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonAvailabilityIntervalToTransportTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayAvailabilityIntervalToApplicationTransform(
  items_?: any,
): Array<AvailabilityInterval> {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonAvailabilityIntervalToApplicationTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonAvailabilityIntervalToTransportTransform(
  input_?: AvailabilityInterval | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    start: input_.start,end: input_.end
  }!;
}export function jsonAvailabilityIntervalToApplicationTransform(
  input_?: any,
): AvailabilityInterval {
  if(!input_) {
    return input_ as any;
  }
    return {
    start: input_.start,end: input_.end
  }!;
}export function jsonCreateMeetingRequestToTransportTransform(
  input_?: CreateMeetingRequest | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    meetingTypeId: input_.meetingTypeId,date: input_.date,startTime: input_.startTime,guest: jsonGuestToTransportTransform(input_.guest)
  }!;
}export function jsonCreateMeetingRequestToApplicationTransform(
  input_?: any,
): CreateMeetingRequest {
  if(!input_) {
    return input_ as any;
  }
    return {
    meetingTypeId: input_.meetingTypeId,date: input_.date,startTime: input_.startTime,guest: jsonGuestToApplicationTransform(input_.guest)
  }!;
}export function jsonGuestToTransportTransform(input_?: Guest | null): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    name: input_.name,email: input_.email,comment: input_.comment
  }!;
}export function jsonGuestToApplicationTransform(input_?: any): Guest {
  if(!input_) {
    return input_ as any;
  }
    return {
    name: input_.name,email: input_.email,comment: input_.comment
  }!;
}export function jsonMeetingToTransportTransform(input_?: Meeting | null): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    id: input_.id,meetingType: jsonMeetingTypeSummaryToTransportTransform(input_.meetingType),date: input_.date,startTime: input_.startTime,endTime: input_.endTime,guest: jsonGuestToTransportTransform(input_.guest)
  }!;
}export function jsonMeetingToApplicationTransform(input_?: any): Meeting {
  if(!input_) {
    return input_ as any;
  }
    return {
    id: input_.id,meetingType: jsonMeetingTypeSummaryToApplicationTransform(input_.meetingType),date: input_.date,startTime: input_.startTime,endTime: input_.endTime,guest: jsonGuestToApplicationTransform(input_.guest)
  }!;
}export function jsonMeetingTypeSummaryToTransportTransform(
  input_?: MeetingTypeSummary | null,
): any {
  if(!input_) {
    return input_ as any;
  }
    return {
    id: input_.id,name: input_.name
  }!;
}export function jsonMeetingTypeSummaryToApplicationTransform(
  input_?: any,
): MeetingTypeSummary {
  if(!input_) {
    return input_ as any;
  }
    return {
    id: input_.id,name: input_.name
  }!;
}export function jsonArrayMeetingToTransportTransform(
  items_?: Array<Meeting> | null,
): any {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonMeetingToTransportTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}export function jsonArrayMeetingToApplicationTransform(
  items_?: any,
): Array<Meeting> {
  if(!items_) {
    return items_ as any;
  }
  const _transformedArray = [];

  for (const item of items_ ?? []) {
    const transformedItem = jsonMeetingToApplicationTransform(item as any);
    _transformedArray.push(transformedItem);
  }

  return _transformedArray as any;
}
