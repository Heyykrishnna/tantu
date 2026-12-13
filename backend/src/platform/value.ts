import { Failure } from "./failure.js";

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Failure(400, "validation_failed", "Expected an object value.");
  return { ...value };
}

export function string(value: unknown): string {
  if (typeof value !== "string") throw new Failure(400, "validation_failed", "Expected a string value.");
  return value;
}

export function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Failure(400, "validation_failed", "Expected an array value.");
  return value;
}
