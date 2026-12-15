import assert from "node:assert/strict";
import { test } from "node:test";
import { api, ApiError, searchResults } from "../lib/api.ts";

test("search responses validate every record before reaching the interface", () => {
  const item = { recordId: "record", targetType: "task", title: "Release", snippet: "Ready", status: "open", updatedAt: "2026-11-01", relevance: 0.5 };
  assert.deepEqual(searchResults({ results: [item] }), { results: [item] });
  assert.deepEqual(searchResults({ results: [] }), { results: [] });
  for (const invalid of [null, {}, { results: null }, { results: [null] }, { results: [{ ...item, targetType: "unknown" }] }, { results: [{ ...item, title: null }] }, { results: [{ ...item, relevance: NaN }] }])
    assert.throws(() => searchResults(invalid));
});

test("a cancelled response cannot publish state after its body finishes reading", async (context) => {
  const controller = new AbortController();
  let parsed = false;
  context.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => { controller.abort(); return {}; } }));
  await assert.rejects(api("/auth/session", () => { parsed = true; }, { signal: controller.signal }), { name: "AbortError" });
  assert.equal(parsed, false);
});

test("cancelling a streaming response preserves cancellation instead of reporting an outage", async (context) => {
  const controller = new AbortController();
  context.mock.method(globalThis, "fetch", async () => ({ ok: true, json: async () => { controller.abort(); throw controller.signal.reason; } }));
  await assert.rejects(api("/auth/session", () => {}, { signal: controller.signal }), { name: "AbortError" });
});

test("API failures preserve lowercase codes, status and retry metadata", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    code: "version_conflict",
    message: "Reload before saving.",
    retryable: false,
  }), { status: 409 }));

  await assert.rejects(api("/tasks", () => {}), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.equal(error.code, "version_conflict");
    assert.equal(error.message, "Reload before saving.");
    assert.equal(error.retryable, false);
    return true;
  });
});

test("connection failures use the lowercase connection_lost code", async (context) => {
  context.mock.method(globalThis, "fetch", async () => { throw new TypeError("Failed to fetch"); });

  await assert.rejects(api("/auth/session", () => {}), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 0);
    assert.equal(error.code, "connection_lost");
    return true;
  });
});

test("unreadable responses use the lowercase service_unavailable code", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response("Unavailable", { status: 503 }));

  await assert.rejects(api("/auth/session", () => {}), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 503);
    assert.equal(error.code, "service_unavailable");
    return true;
  });
});
