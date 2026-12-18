import {
  type Client,
  type ClientOptions,
  getClient,
} from "@typespec/ts-http-runtime";

export interface PublicV1ClientContext extends Client {

}export interface PublicV1ClientOptions extends ClientOptions {
  endpoint?: string;
}export function createPublicV1ClientContext(
  endpoint: "http://localhost:8080/api/calendar" | "https://localhost/api/calendar" | string,
  options?: PublicV1ClientOptions,
): PublicV1ClientContext {
  const params: Record<string, any> = {
    endpoint: options?.endpoint ?? "http://localhost:8080/api/calendar"
  };
  const resolvedEndpoint = "{endpoint}".replace(/{([^}]+)}/g, (_, key) =>
    key in params ? String(params[key]) : (() => { throw new Error(`Missing parameter: ${key}`); })()
  );;return getClient(resolvedEndpoint,{
    ...options
  })
}
