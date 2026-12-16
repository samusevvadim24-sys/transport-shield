import { NextResponse } from "next/server";

const RPC_ERROR_STATUS: Record<string, number> = {
  PT422: 422,
  PT409: 409,
  PT403: 403,
  PT404: 404,
};

type RpcErrorLike = { code?: unknown; message?: unknown };

/**
 * Maps a PostgREST error raised by our RPCs (custom PT4xx SQLSTATE codes)
 * to an HTTP response. Returns null for unexpected errors so the caller can
 * log them and answer with 500.
 */
export function rpcErrorResponse(error: unknown, fallback: string): NextResponse | null {
  if (typeof error !== "object" || error === null) return null;
  const { code, message } = error as RpcErrorLike;
  if (typeof code !== "string") return null;
  const status = RPC_ERROR_STATUS[code];
  if (!status) return null;
  const text = typeof message === "string" && message.trim() ? message : fallback;
  return NextResponse.json({ error: text, code }, { status });
}
