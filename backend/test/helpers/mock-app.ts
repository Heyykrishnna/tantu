import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/environment.js";
import type { Database, Scope } from "../../src/platform/database/database.js";
import { TokenBucketRateLimiter } from "../../src/platform/resilience.js";
import { digest } from "../../src/modules/workspace-access/credentials.js";

const defaultStorageDir = mkdtempSync(join(tmpdir(), "tantu-mock-storage-"));

export type WorkspaceRole = "owner" | "admin" | "member" | "guest" | "nonmember";

export interface MockQueryHandler {
  (sql: string, params: unknown[]): Promise<{ rows: unknown[]; rowCount?: number }> | { rows: unknown[]; rowCount?: number };
}

export const TEST_WS = "11111111-1111-4111-8111-111111111111";
export const TEST_USER = "22222222-2222-4222-8222-222222222222";
export const TEST_RECORD = "33333333-3333-4333-8333-333333333333";
export const TEST_PROJECT = "44444444-4444-4444-8444-444444444444";
export const TEST_TOKEN = "session-secret-token";
export const TEST_CSRF = "csrf-secret-token";
export const TEST_ORIGIN = "http://localhost:3000";

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    cookie: `tantu_session=${TEST_TOKEN}`,
    origin: TEST_ORIGIN,
    "x-csrf-token": TEST_CSRF,
    ...extra,
  };
}

export function createTestApp(options: {
  role?: WorkspaceRole;
  storagePath?: string;
  dbReady?: boolean;
  onQuery?: MockQueryHandler;
  rateLimit?: { capacity: number; refillPerSecond: number };
} = {}) {
  const role = options.role ?? "owner";
  const dbReady = options.dbReady ?? true;
  const sessionHash = digest(TEST_TOKEN);
  const csrfHash = digest(TEST_CSRF);

  const handleSql = async (sql: string, params: unknown[] = []) => {
    if (sql.includes("to_regclass")) {
      return { rows: [{ name: "tantu_jobs.version" }], rowCount: 1 };
    }
    if (sql.includes("tantu_jobs.version")) {
      return { rows: [{ version: 40, cron_on: null }], rowCount: 1 };
    }
    if (sql.includes("tantu_jobs.")) {
      return { rows: [{ backlog: "1", failed: "0", deadLetters: "0", oldestAgeSeconds: "0", version: 40 }], rowCount: 1 };
    }
    if (sql.includes("FROM tantu.sessions")) {
      if (params[0] !== sessionHash) return { rows: [], rowCount: 0 };
      return {
        rows: [{ userId: TEST_USER, email: "tester@example.test", name: "Test User", csrfHash }],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM tantu.memberships")) {
      if (role === "nonmember") return { rows: [], rowCount: 0 };
      return { rows: [{ role }], rowCount: 1 };
    }
    if (sql.trim() === "SELECT 1") {
      if (!dbReady) throw new Error("DB offline");
      return { rows: [{ "?column?": 1 }], rowCount: 1 };
    }
    if (options.onQuery) {
      const custom = await options.onQuery(sql, params);
      return { rows: custom.rows, rowCount: custom.rowCount ?? custom.rows.length };
    }
    if (sql.includes("pg_class") && sql.includes("relforcerowsecurity")) {
      return { rows: [{ total: "10", forced: "10" }], rowCount: 1 };
    }
    if (sql.includes("stalePending")) {
      return { rows: [{ stalePending: "0" }], rowCount: 1 };
    }
    if (sql.includes("deadLetters") && sql.includes("queueCheck") === false && !sql.includes("backlog")) {
      return { rows: [{ deadLetters: "0" }], rowCount: 1 };
    }
    if (sql.includes("backlog") && sql.includes("tantu_jobs.job")) {
      return { rows: [{ backlog: "1", failed: "0", deadLetters: "0", oldestAgeSeconds: "0" }], rowCount: 1 };
    }
    if (sql.includes("FROM tantu.workspace_counts") || sql.includes("tantu.workspace_counts")) {
      return { rows: [{ record_count: 2, project_count: 1, file_bytes: "1024", recordCount: 2, projectCount: 1, fileBytes: "1024" }], rowCount: 1 };
    }
    if (sql.includes("FROM tantu.workspace_quotas")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("SELECT id FROM tantu.records") || sql.includes("FROM tantu.records WHERE id=$1") || sql.includes("tantu.can_access(id,true)")) {
      return { rows: [{ id: TEST_RECORD, kind: "page", canEdit: true, version: 1, body: { type: "doc", content: [] }, title: "Doc", visibility: "workspace", owner_id: TEST_USER, workspace_id: TEST_WS, status: "open", priority: "normal", parent_id: null, deadline: null, estimate_minutes: null, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" }], rowCount: 1 };
    }
    if (sql.includes("FROM tantu.projects WHERE workspace_id")) {
      return { rows: [{ id: TEST_PROJECT, title: "Alpha", visibility: "workspace", owner_id: TEST_USER, openTasks: 1, baselineMinutes: 60 }], rowCount: 1 };
    }
    if (sql.includes("FROM tantu.users")) {
      return { rows: [{ id: TEST_USER, email: "tester@example.test", name: "Test User" }], rowCount: 1 };
    }
    if (sql.includes("FROM tantu.decisions") && sql.includes("WHERE workspace_id = $1 AND id = $2")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            ownerId: TEST_USER,
            title: "D1",
            rationale: "R1",
            status: "confirmed",
            decisionDate: "2026-11-01",
            supportingEvidence: [],
            affectedWorkIds: [],
            supersededById: null,
            version: 1,
            createdAt: "2026-11-01T00:00:00Z",
            updatedAt: "2026-11-01T00:00:00Z",
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes("INSERT INTO tantu.export_jobs")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            userId: TEST_USER,
            status: "completed",
            format: params[2] ?? "json",
            payload: {},
            bytes: 42,
            expiresAt: "2026-11-08T00:00:00Z",
            createdAt: "2026-11-01T00:00:00Z",
          },
        ],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  };

  const mockDatabase = {
    pool: {
      query: handleSql,
      end: async () => { },
    },
    attachObservability: () => { },
    poolStats: () => ({ totalCount: 4, idleCount: 3, waitingCount: 0 }),
    verifyRole: async () => { },
    transaction: async <T>(_scope: Scope | undefined, callback: (client: unknown) => Promise<T>): Promise<T> => {
      const client = { query: handleSql };
      return callback(client);
    },
    close: async () => { },
  } as unknown as Database;

  const settings = {
    origin: TEST_ORIGIN,
    secureCookies: false,
    storagePath: options.storagePath ?? defaultStorageDir,
    signingSecret: "test-signing-secret-1234567890",
    scannerHost: "127.0.0.1",
    scannerPort: 3310,
    smtp: {
      host: "127.0.0.1",
      port: 587,
      user: "",
      pass: "",
      fromName: "tantu",
      fromEmail: "support@dradix.dev",
    },
  };

  const app = createApp(readEnvironment({ NODE_ENV: "test" }), {
    database: mockDatabase,
    settings,
    ...(options.rateLimit
      ? { rateLimiter: new TokenBucketRateLimiter(options.rateLimit.capacity, options.rateLimit.refillPerSecond) }
      : {}),
  });

  return { app, mockDatabase };
}
