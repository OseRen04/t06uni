// エラー応答(openapi.yaml の components/schemas/Error)
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ZodError } from "zod";

export type ErrorCode = "VALIDATION_FAILED" | "UNAUTHENTICATED" | "NOT_FOUND" | "SLOT_OCCUPIED" | "INTERNAL" | "MAP_UNAVAILABLE";

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  SLOT_OCCUPIED: 409,
  INTERNAL: 500,
  MAP_UNAVAILABLE: 503,
};

/** ルートの中で throw すると、app.onError が Error の形で返す */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
  get status() {
    return STATUS[this.code];
  }
}

export const validationFailed = (message: string, details: Record<string, unknown> = {}) =>
  new ApiError("VALIDATION_FAILED", message, details);
export const notFound = (message: string) => new ApiError("NOT_FOUND", message);
export const unauthenticated = () => new ApiError("UNAUTHENTICATED", "ログインしてください");

/** zod の検証エラーを VALIDATION_FAILED にする。1 件目のメッセージを message に、全件を details.fieldErrors に入れる */
export function fromZodError(err: ZodError): ApiError {
  const fieldErrors = err.issues.map(i => ({ field: i.path.join(".") || "(body)", message: i.message }));
  return validationFailed(fieldErrors[0]?.message ?? "入力内容を確認してください", { fieldErrors });
}

export function sendError(c: Context, err: ApiError) {
  return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
}
