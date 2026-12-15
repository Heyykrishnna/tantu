import assert from "node:assert/strict";
import test from "node:test";
import {
  ApiError,
  acknowledgment,
  canonical,
  choice,
  file,
  items,
  list,
  page,
  record,
  searchResults,
  session,
  string,
  workspace,
} from "../lib/api.ts";
import { parsePreferences, resolveTheme } from "../lib/appearance.ts";
import {
  invitationAccepted,
  invitationCreated,
  invitationPath,
  invitationPreview,
  invitationToken,
  locationInvitation,
  pendingInvitation,
} from "../lib/invitations.ts";
import { resolveView, workspaceViews } from "../lib/navigation.ts";
import { apiPath } from "../lib/paths.ts";
import { promiseItem } from "../lib/promises.ts";
import { moveOption, selectValues } from "../lib/select-options.ts";
import type { SelectOption } from "../lib/select-options.ts";
import { applyTheme } from "../lib/theme.ts";
import type { ClassValue } from "../lib/utils.ts";
import { cn } from "../lib/utils.ts";

for (const view of workspaceViews) {
  test(`resolveView resolves canonical workspace view "${view}"`, () => {
    assert.equal(resolveView(view), view);
  });
}

for (const badView of [null, undefined, "", "unknown", "TASKS", " tasks ", "overview", "__proto__"]) {
  test(`resolveView rejects non-canonical view ${JSON.stringify(badView)}`, () => {
    assert.equal(resolveView(badView), null);
  });
}

const validApiPaths: Array<[string, string]> = [
  ["/workspaces", "/api/v1/workspaces"],
  ["workspaces", "/api/v1/workspaces"],
  ["/api/v1", "/api/v1"],
  ["/api/v1/workspaces/123/tasks", "/api/v1/workspaces/123/tasks"],
  ["/api/v1?cursor=abc", "/api/v1?cursor=abc"],
  ["/auth/session", "/api/v1/auth/session"],
  ["auth/login", "/api/v1/auth/login"],
  ["/workspaces/w1/search?q=alpha", "/api/v1/workspaces/w1/search?q=alpha"],
];

for (const [input, expected] of validApiPaths) {
  test(`apiPath normalizes "${input}" -> "${expected}"`, () => {
    assert.equal(apiPath(input), expected);
  });
}

const rejectedApiPaths = [
  "",
  "//evil.example/api",
  "https://evil.example/api",
  "http://localhost:8080/api",
  "javascript:alert(1)",
  "data:text/html,hi",
  "file:///etc/passwd",
  "/workspaces\\..\\admin",
];

for (const badPath of rejectedApiPaths) {
  test(`apiPath rejects unsafe/external path ${JSON.stringify(badPath)}`, () => {
    assert.throws(() => apiPath(badPath));
  });
}

const apiErrorMatrix: Array<[number, boolean | undefined, boolean]> = [
  [400, undefined, false],
  [401, undefined, false],
  [403, undefined, false],
  [404, undefined, false],
  [408, true, true],
  [409, undefined, false],
  [413, undefined, false],
  [422, undefined, false],
  [429, true, true],
  [500, true, true],
  [502, true, true],
  [503, true, true],
  [504, true, true],
  [500, false, false],
  [400, true, true],
];

for (const [status, explicit, expected] of apiErrorMatrix) {
  test(`ApiError status=${status} explicit=${String(explicit)} -> retryable=${expected}`, () => {
    const err = new ApiError(status, "CODE", "Msg", explicit);
    assert.equal(err.status, status);
    assert.equal(err.code, "CODE");
    assert.equal(err.message, "Msg");
    assert.equal(err.retryable, expected);
  });
}

const twMergeMatrix: Array<[ClassValue[], string]> = [
  [["px-2 py-1", "px-4"], "py-1 px-4"],
  [["text-sm text-slate-500", "text-lg text-indigo-600"], "text-lg text-indigo-600"],
  [["bg-white dark:bg-zinc-900", "bg-slate-50"], "dark:bg-zinc-900 bg-slate-50"],
  [["rounded-md", "rounded-xl"], "rounded-xl"],
  [["flex items-center", false && "hidden", undefined, "gap-2"], "flex items-center gap-2"],
  [["w-4 h-4", "size-6"], "size-6"],
  [["border border-neutral-200", "border-transparent"], "border border-transparent"],
  [["font-medium", "font-semibold"], "font-semibold"],
];

for (const [inputs, expected] of twMergeMatrix) {
  test(`cn() resolves Tailwind v4 utilities ${JSON.stringify(inputs)}`, () => {
    assert.equal(cn(...inputs), expected);
  });
}

for (const bad of [null, undefined, 1, "x", [], true]) {
  test(`record() rejects non-object ${JSON.stringify(bad)}`, () => {
    assert.throws(() => record(bad));
  });
}

for (const bad of [null, undefined, 123, {}, []]) {
  test(`string() rejects non-string ${JSON.stringify(bad)}`, () => {
    assert.throws(() => string(bad));
  });
}

for (const role of ["owner", "admin", "member", "guest"] as const) {
  test(`workspace() parses role "${role}" and preserves icon fallback`, () => {
    const parsed = workspace({ id: "w1", name: "Core", role });
    assert.equal(parsed.id, "w1");
    assert.equal(parsed.name, "Core");
    assert.equal(parsed.role, role);
    assert.equal(parsed.icon, "⚡");
  });
}

test("workspace() rejects invalid role", () => {
  assert.throws(() => workspace({ id: "w1", name: "Core", role: "superuser" }));
});

test("session() parses valid user and csrf token and rejects malformed payloads", () => {
  const s = session({ csrf: "csrf-1", user: { id: "u1", email: "a@b.com", name: "Alice" } });
  assert.equal(s.csrf, "csrf-1");
  assert.equal(s.user.email, "a@b.com");
  assert.throws(() => session({ csrf: "csrf-1", user: null }));
});

for (const state of ["pending", "clean", "unavailable", "rejected", "deleted"] as const) {
  test(`file() accepts state "${state}"`, () => {
    const f = file({ id: "f1", name: "doc.pdf", state, bytes: 1024 });
    assert.equal(f.state, state);
    assert.equal(f.bytes, 1024);
  });
}

test("canonical(), items(), page(), acknowledgment(), and searchResults() enforce strict contract shapes", () => {
  const rec = canonical({
    id: "r1",
    workspaceId: "w1",
    kind: "task",
    title: "Test",
    visibility: "workspace",
    ownerId: "u1",
    version: 1,
    body: { type: "doc", content: [] },
    status: "open",
    priority: "urgent",
    parentId: null,
    deadline: null,
    estimateMinutes: 30,
    canEdit: true,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  });
  assert.equal(rec.id, "r1");
  assert.equal(rec.priority, "urgent");

  const paged = page({ items: [rec], nextCursor: "abc" });
  assert.equal(paged.items.length, 1);
  assert.equal(paged.nextCursor, "abc");

  const parseNames = items(string);
  assert.deepEqual(parseNames({ items: ["a", "b"] }), ["a", "b"]);
  assert.throws(() => parseNames({ items: "bad" }));
  assert.throws(() => choice("z", ["a", "b"]));
  assert.doesNotThrow(() => acknowledgment({ ok: true }));
  assert.throws(() => acknowledgment("bad"));
  assert.deepEqual(list([1, 2], (v) => Number(v) * 2), [2, 4]);

  const sr = searchResults({
    results: [
      {
        recordId: "r1",
        targetType: "task",
        title: "Hit",
        snippet: "...Hit...",
        status: "open",
        updatedAt: "2026-11-01T00:00:00Z",
        relevance: 0.95,
      },
    ],
  });
  assert.equal(sr.results.length, 1);
});

const prefThemes: Array<["system" | "light" | "dark", boolean, "light" | "dark"]> = [
  ["light", true, "light"],
  ["light", false, "light"],
  ["dark", false, "dark"],
  ["dark", true, "dark"],
  ["system", true, "dark"],
  ["system", false, "light"],
];

for (const [pref, systemDark, expected] of prefThemes) {
  test(`resolveTheme("${pref}", systemDark=${systemDark}) -> "${expected}"`, () => {
    assert.equal(resolveTheme(pref, systemDark), expected);
  });
}

test("parsePreferences validates themes, densities, accents, weekStarts, and motion flags", () => {
  const valid = parsePreferences({
    preferences: {
      theme: "dark",
      density: "compact",
      timezone: "Asia/Kolkata",
      weekStart: "monday",
      locale: "en-IN",
      accent: "indigo",
      reduceMotion: true,
      updatedAt: "2026-11-01T00:00:00Z",
    },
  });
  assert.equal(valid.theme, "dark");
  assert.equal(valid.density, "compact");
  assert.equal(valid.reduceMotion, true);
  assert.throws(() =>
    parsePreferences({
      preferences: {
        theme: "dark",
        density: "compact",
        timezone: "UTC",
        weekStart: "monday",
        locale: "en-US",
        accent: "indigo",
        reduceMotion: "yes",
        updatedAt: "2026-11-01T00:00:00Z",
      },
    }),
  );
});

test("invitations parsers handle token extraction, escaping, previews, and acceptance", () => {
  const sampleToken = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";
  assert.equal(invitationToken(`/settings#invite=${sampleToken}`), sampleToken);
  assert.equal(locationInvitation({ search: "?w=1", hash: `#invite=${sampleToken}` }), sampleToken);
  assert.equal(invitationPath("ws 1/a"), "/settings?w=ws%201%2Fa&section=members");

  const pending = pendingInvitation({
    id: "inv1",
    email: "alice@example.com",
    role: "member",
    recordId: null,
    permission: "edit",
    expiresAt: "2026-11-05T00:00:00Z",
  });
  assert.equal(pending.role, "member");
  assert.ok(
    invitationCreated({
      id: "i1",
      token: sampleToken,
      link: "/settings#invite=" + sampleToken,
      delivery: { status: "sent", message: "Delivered" },
    }),
  );
  assert.ok(
    invitationPreview({
      invitation: {
        workspaceId: "w1",
        workspaceName: "Core",
        email: "guest@example.com",
        role: "guest",
        expiresAt: "2026-11-05T00:00:00Z",
      },
    }),
  );
  assert.equal(invitationAccepted({ workspaceId: "w1", csrf: "c1" }).csrf, "c1");
});

const promiseStates: Array<["inferred" | "confirmed", "pending" | "fulfilled" | "broken"]> = [
  ["inferred", "pending"],
  ["confirmed", "pending"],
  ["confirmed", "fulfilled"],
  ["confirmed", "broken"],
];

for (const [confirmationState, status] of promiseStates) {
  test(`promiseItem validates state=${confirmationState} status=${status}`, () => {
    const p = promiseItem({
      id: "p1",
      workspaceId: "w1",
      creatorId: "u1",
      responsibleId: "u2",
      title: "Ship docs",
      agreedDate: "2026-11-10",
      confirmationState,
      status,
      sourceRecordId: null,
      taskId: null,
      notes: "",
      version: 2,
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    });
    assert.equal(p.status, status);
    assert.equal(p.confirmationState, confirmationState);
  });
}

test("promiseItem rejects version < 1", () => {
  assert.throws(() =>
    promiseItem({
      id: "p1",
      workspaceId: "w1",
      creatorId: "u1",
      responsibleId: "u2",
      title: "Bad",
      agreedDate: null,
      confirmationState: "confirmed",
      status: "pending",
      sourceRecordId: null,
      taskId: null,
      notes: "",
      version: 0,
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    }),
  );
});

const optionList: SelectOption[] = [
  { value: "a", label: "A", disabled: false, selected: false },
  { value: "b", label: "B", disabled: true, selected: false },
  { value: "c", label: "C", disabled: false, selected: true },
];

for (const [startIdx, dir, expected] of [
  [0, 1, 2],
  [2, 1, 0],
  [2, -1, 0],
  [0, -1, 2],
] as Array<[number, 1 | -1, number]>) {
  test(`moveOption skips disabled option from idx=${startIdx} dir=${dir} -> ${expected}`, () => {
    assert.equal(moveOption(optionList, startIdx, dir), expected);
  });
}

test("moveOption returns -1 when all options are disabled and selectValues normalizes scalar/array/undefined", () => {
  assert.equal(moveOption([{ value: "x", label: "X", disabled: true, selected: false }], 0, 1), -1);
  assert.deepEqual(selectValues(undefined), []);
  assert.deepEqual(selectValues("a"), ["a"]);
  assert.deepEqual(selectValues(42), ["42"]);
  assert.deepEqual(selectValues(["a", "b"]), ["a", "b"]);
});

const sampleToken43 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklm0123";
const validTokens = [
  sampleToken43,
  `/settings#invite=${sampleToken43}`,
  `/settings?foo=bar#invite=${sampleToken43}`,
  `https://example.test/settings#invite=${sampleToken43}`,
  `/settings?invite=${sampleToken43}`,
  `/settings#invitation=${sampleToken43}`,
  `/settings?token=${sampleToken43}`,
];

for (const rawUrl of validTokens) {
  test(`invitationToken extracts 43-char token from "${rawUrl.slice(0, 32)}"`, () => {
    const tok = invitationToken(rawUrl);
    assert.equal(tok, sampleToken43);
  });
}

for (const noTokenUrl of ["", "/settings", "/settings#", "/settings#invite=", "/settings#invite=too_short", "/tasks?foo=bar", "javascript:alert(1)#invite=" + sampleToken43]) {
  test(`invitationToken returns null when absent/invalid in "${noTokenUrl.slice(0, 36)}"`, () => {
    assert.equal(invitationToken(noTokenUrl), null);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`applyTheme("${theme}") updates dataset, classList, and colorScheme`, () => {
    const classes = new Set<string>(theme === "light" ? ["dark"] : []);
    const root = {
      dataset: {} as Record<string, string>,
      style: { colorScheme: "" },
      classList: {
        toggle: (name: string, force?: boolean) => {
          if (force) classes.add(name);
          else classes.delete(name);
        },
      },
    };
    applyTheme(theme, root);
    assert.equal(root.dataset.theme, theme);
    assert.equal(root.style.colorScheme, theme);
    assert.equal(classes.has("dark"), theme === "dark");
  });
}

const extraCnCases: Array<[string[], string]> = [
  [["p-4", "p-2"], "p-2"],
  [["m-1", "m-4"], "m-4"],
  [["gap-2", "gap-6"], "gap-6"],
  [["text-xs", "text-base"], "text-base"],
  [["opacity-50", "opacity-100"], "opacity-100"],
  [["z-10", "z-50"], "z-50"],
  [["shadow-sm", "shadow-lg"], "shadow-lg"],
  [["h-8", "h-10"], "h-10"],
  [["w-full", "w-1/2"], "w-1/2"],
  [["justify-start", "justify-between"], "justify-between"],
];

for (const [cls, expected] of extraCnCases) {
  test(`cn() merges conflicting class group ${JSON.stringify(cls)}`, () => {
    assert.equal(cn(...cls), expected);
  });
}

for (const accent of ["neutral", "indigo", "sage"] as const) {
  for (const density of ["comfortable", "compact"] as const) {
    for (const weekStart of ["sunday", "monday"] as const) {
      test(`parsePreferences accepts accent=${accent} density=${density} weekStart=${weekStart}`, () => {
        const parsed = parsePreferences({
          preferences: {
            theme: "system",
            density,
            timezone: "UTC",
            weekStart,
            locale: "en-US",
            accent,
            reduceMotion: false,
            updatedAt: "2026-11-01T00:00:00Z",
          },
        });
        assert.equal(parsed.accent, accent);
        assert.equal(parsed.density, density);
        assert.equal(parsed.weekStart, weekStart);
      });
    }
  }
}

for (const badAccent of ["purple", "crimson", "", 42, null]) {
  test(`parsePreferences rejects invalid accent ${JSON.stringify(badAccent)}`, () => {
    assert.throws(() =>
      parsePreferences({
        preferences: {
          theme: "system",
          density: "comfortable",
          timezone: "UTC",
          weekStart: "monday",
          locale: "en-US",
          accent: badAccent,
          reduceMotion: false,
          updatedAt: "2026-11-01T00:00:00Z",
        },
      }),
    );
  });
}

for (const kind of ["task", "page"] as const) {
  for (const visibility of ["private", "workspace"] as const) {
    for (const priority of ["urgent", "high", "normal", "low"] as const) {
      test(`canonical() accepts kind=${kind} visibility=${visibility} priority=${priority}`, () => {
        const rec = canonical({
          id: "r1",
          workspaceId: "w1",
          kind,
          title: "Item",
          visibility,
          ownerId: "u1",
          version: 1,
          body: { type: "doc", content: [] },
          status: "open",
          priority,
          parentId: null,
          deadline: null,
          estimateMinutes: null,
          canEdit: true,
          createdAt: "2026-11-01T00:00:00Z",
          updatedAt: "2026-11-01T00:00:00Z",
        });
        assert.equal(rec.kind, kind);
        assert.equal(rec.visibility, visibility);
        assert.equal(rec.priority, priority);
      });
    }
  }
}
