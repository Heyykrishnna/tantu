import { Pool } from "pg";
import type { PoolClient, PoolConfig } from "pg";
import { databaseConfig } from "./connection.js";
import type { ObservabilityRegistry } from "../observability.js";

export interface Scope {
  readonly userId: string;
  readonly workspaceId: string;
}

export class Database {
  readonly pool: Pool;
  private observability?: ObservabilityRegistry;

  constructor(configuration: PoolConfig, observability?: ObservabilityRegistry) {
    if (observability) {
      this.observability = observability;
    }
    this.pool = new Pool({ max: 12, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5000, statement_timeout: 10_000, ...databaseConfig(configuration) });
    this.pool.on("error", (error: Error & { code?: string }) => {
      process.stderr.write(JSON.stringify({ event: "database_pool_error", code: error.code ?? "unknown" }) + "\n");
    });
  }

  attachObservability(observability: ObservabilityRegistry): void {
    this.observability = observability;
  }

  poolStats(): { totalCount: number; idleCount: number; waitingCount: number } {
    return {
      totalCount: this.pool.totalCount,
      idleCount: this.pool.idleCount,
      waitingCount: this.pool.waitingCount,
    };
  }

  async verifyRole(): Promise<void> {
    const result = await this.pool.query<{ unsafe: boolean }>("SELECT rolsuper OR rolbypassrls OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='tantu' AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')) AS unsafe FROM pg_roles WHERE rolname=current_user");
    if (result.rows[0]?.unsafe !== false) throw new Error("Runtime database role must not be superuser, bypass row security, or inherit canonical table ownership.");
    await this.pool.query("SELECT 1 FROM tantu.records LIMIT 0");
  }

  async transaction<T>(scope: Scope | undefined, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const startedAt = performance.now();
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query("BEGIN");
      if (scope) await client.query("SELECT set_config('tantu.actor',$1,true),set_config('tantu.tenant',$2,true)", [scope.userId, scope.workspaceId]);
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        broken = true;
      }
      throw error;
    } finally {
      this.observability?.recordDbQuery(performance.now() - startedAt);
      client.release(broken);
    }
  }

  async close(): Promise<void> { await this.pool.end(); }
}
