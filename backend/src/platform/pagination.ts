import { Failure } from "./failure.js";

export interface CursorPage<T> {
  readonly items: T[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export function readLimit(raw: string | number | undefined, fallback = 25, max = 100): number {
  if (raw === undefined) return fallback;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
    throw new Failure(400, "invalid_pagination", `Page limit must be an integer between 1 and ${max}.`);
  }
  return parsed;
}

export function encodeCursor(payload: Record<string, string | number>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor<T extends Record<string, string | number> = Record<string, string | number>>(token: string | undefined): T | null {
  if (!token) return null;
  if (token.length > 512) throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  try {
    const parsed: unknown = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
    }
    const entries = Object.entries(parsed);
    if (!entries.length) throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
    for (const [, value] of entries) {
      if (typeof value !== "string" && typeof value !== "number") {
        throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
      }
    }
    return parsed as T;
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }
}

export function pageRows<T>(rows: T[], limit: number, buildCursor: (item: T) => Record<string, string | number>): CursorPage<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(buildCursor(last)) : null,
    hasMore,
  };
}
