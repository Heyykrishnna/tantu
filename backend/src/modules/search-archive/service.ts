import type { PoolClient } from "pg";
import { Failure } from "../../platform/failure.js";

export type SearchTargetType = "task" | "page" | "project" | "mail" | "promise";

export interface SearchResultItem {
  recordId: string;
  targetType: SearchTargetType;
  title: string;
  snippet: string;
  status: string;
  updatedAt: string;
  relevance: number;
}

export interface ArchiveManifestRecord {
  id: string;
  workspaceId: string;
  generation: string;
  streamHash: string;
  sidecarHash: string;
  recordCount: number;
  compressedBytes: number;
  uncompressedBytes: number;
  privacyCompartment: "standard" | "restricted";
  encryptionKeyId: string | null;
  status: "active" | "compacted" | "tombstoned";
  createdAt: string;
}

export interface ArchiveEntryInput {
  recordId: string;
  targetType: SearchTargetType;
  title: string;
  snippet?: string;
}

export interface ArchiveQueryResult {
  state: "complete" | "partial" | "timeout" | "failed";
  generation: string;
  matchedRecordIds: string[];
  matches: Array<{ recordId: string; targetType: SearchTargetType; title: string; snippet: string }>;
  stats: {
    scannedRecords: number;
    bytesEvaluated: number;
    tombstonesSkipped: number;
  };
}

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export async function upsertSearch(
  client: PoolClient,
  workspaceId: string,
  recordId: string,
  targetType: SearchTargetType,
  title: string,
  snippet: string,
  ownerId: string,
  visibility: "private" | "workspace" = "private",
  status: string = "open",
  tags: string[] = [],
): Promise<void> {
  const content = `${title} ${snippet}`.trim();
  await client.query(
    `INSERT INTO tantu.search_projections(
      workspace_id, record_id, target_type, title, snippet, content_tsv,
      owner_id, visibility, status, tags, updated_at
    ) VALUES(
      $1, $2, $3, $4, $5, to_tsvector('simple', $6), $7, $8, $9, $10, now()
    ) ON CONFLICT(workspace_id, target_type, record_id) DO UPDATE SET
      title = excluded.title,
      snippet = excluded.snippet,
      content_tsv = excluded.content_tsv,
      owner_id = excluded.owner_id,
      visibility = excluded.visibility,
      status = excluded.status,
      tags = excluded.tags,
      updated_at = now()`,
    [workspaceId, recordId, targetType, title, snippet, content, ownerId, visibility, status, tags],
  );
}

export async function deleteSearch(
  client: PoolClient,
  workspaceId: string,
  recordId: string,
  targetType?: SearchTargetType,
): Promise<void> {
  if (targetType) {
    await client.query("DELETE FROM tantu.search_projections WHERE workspace_id = $1 AND record_id = $2 AND target_type = $3", [workspaceId, recordId, targetType]);
  } else {
    await client.query("DELETE FROM tantu.search_projections WHERE workspace_id = $1 AND record_id = $2", [workspaceId, recordId]);
  }
}

export async function syncSearchRecord(
  client: PoolClient,
  workspaceId: string,
  recordId: string,
): Promise<void> {
  const row = (await client.query<{
    id: string;
    kind: "task" | "page";
    title: string;
    owner_id: string;
    visibility: "private" | "workspace";
    status: string;
    deleted_at: Date | null;
  }>("SELECT id, kind, title, owner_id, visibility, status, deleted_at FROM tantu.records WHERE id=$1 AND workspace_id=$2", [recordId, workspaceId])).rows[0];

  if (!row || row.deleted_at) {
    await deleteSearch(client, workspaceId, recordId);
    return;
  }
  await upsertSearch(client, workspaceId, row.id, row.kind, row.title, row.title, row.owner_id, row.visibility, row.status);
}

export async function searchLiveRecords(
  client: PoolClient,
  workspaceId: string,
  query: string,
  types?: SearchTargetType[],
  limit: number = 25,
): Promise<{ results: SearchResultItem[]; freshness: string }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: [], freshness: "fresh" };
  }

  const escapedLike = `%${escapeLikePattern(trimmed)}%`;
  const boundedLimit = Math.min(Math.max(1, limit), 50);
  const typeFilter = types && types.length > 0 ? "AND target_type = ANY($4)" : "";
  const params: unknown[] = [workspaceId, escapedLike, trimmed];
  if (types && types.length > 0) params.push(types);
  params.push(boundedLimit);
  const limitParamIndex = params.length;

  const result = await client.query<{
    record_id: string;
    target_type: SearchTargetType;
    title: string;
    snippet: string;
    status: string;
    updated_at: string;
    relevance: number;
  }>(
    `WITH live_candidates AS (
      SELECT record_id, target_type, title, snippet, status, updated_at, content_tsv
      FROM tantu.search_projections
      WHERE workspace_id = $1
      UNION ALL
      SELECT r.id AS record_id, r.kind AS target_type, r.title, r.title AS snippet, r.status, r.updated_at, to_tsvector('simple', r.title) AS content_tsv
      FROM tantu.records r
      WHERE r.workspace_id = $1 AND r.deleted_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM tantu.search_projections sp WHERE sp.workspace_id=$1 AND sp.target_type=r.kind AND sp.record_id=r.id)
      UNION ALL
      SELECT p.id AS record_id, 'project' AS target_type, p.title, p.title AS snippet, p.state AS status, now() AS updated_at, to_tsvector('simple', p.title) AS content_tsv
      FROM tantu.projects p
      WHERE p.workspace_id = $1
        AND NOT EXISTS(SELECT 1 FROM tantu.search_projections sp WHERE sp.workspace_id=$1 AND sp.target_type='project' AND sp.record_id=p.id)
    )
    SELECT
      record_id,
      target_type,
      title,
      snippet,
      status,
      updated_at::text,
      CASE
        WHEN lower(title) = lower($3) THEN 100
        WHEN title ILIKE $2 ESCAPE '\\' THEN 50
        ELSE 10
      END AS relevance
    FROM live_candidates
    WHERE (title ILIKE $2 ESCAPE '\\' OR snippet ILIKE $2 ESCAPE '\\' OR content_tsv @@ plainto_tsquery('simple', $3))
      ${typeFilter}
    ORDER BY relevance DESC, updated_at DESC
    LIMIT $${limitParamIndex}`,
    params,
  );

  return {
    results: result.rows.map((row) => ({
      recordId: row.record_id,
      targetType: row.target_type,
      title: row.title,
      snippet: row.snippet,
      status: row.status,
      updatedAt: row.updated_at,
      relevance: row.relevance,
    })),
    freshness: "fresh",
  };
}

export async function registerArchive(
  client: PoolClient,
  workspaceId: string,
  input: {
    generation: string;
    streamHash: string;
    sidecarHash: string;
    recordCount: number;
    compressedBytes: number;
    uncompressedBytes: number;
    privacyCompartment?: "standard" | "restricted";
    encryptionKeyId?: string | null;
    entries?: ArchiveEntryInput[];
  },
  ownerId?: string,
): Promise<ArchiveManifestRecord> {
  if (input.streamHash.length !== 64 || input.sidecarHash.length !== 64 || !/^[0-9a-f]{64}$/i.test(input.streamHash) || !/^[0-9a-f]{64}$/i.test(input.sidecarHash)) {
    throw new Failure(400, "invalid_hash", "Stream and sidecar hashes must be 64-character SHA-256 digests.");
  }

  const result = await client.query<ArchiveManifestRecord>(
    `INSERT INTO tantu.archive_manifests(
      workspace_id, generation, stream_hash, sidecar_hash, record_count,
      compressed_bytes, uncompressed_bytes, privacy_compartment, encryption_key_id
    ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
    RETURNING
      id,
      workspace_id AS "workspaceId",
      generation,
      stream_hash AS "streamHash",
      sidecar_hash AS "sidecarHash",
      record_count AS "recordCount",
      compressed_bytes AS "compressedBytes",
      uncompressed_bytes AS "uncompressedBytes",
      privacy_compartment AS "privacyCompartment",
      encryption_key_id AS "encryptionKeyId",
      status,
      created_at::text AS "createdAt"`,
    [
      workspaceId,
      input.generation,
      input.streamHash,
      input.sidecarHash,
      input.recordCount,
      input.compressedBytes,
      input.uncompressedBytes,
      input.privacyCompartment ?? "standard",
      input.encryptionKeyId ?? null,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Failure(500, "database_error", "Archive manifest could not be recorded.");

  if (input.entries?.length && ownerId) {
    for (const entry of input.entries.slice(0, 500)) {
      await client.query(
        `INSERT INTO tantu.archive_entries(workspace_id, generation, record_id, target_type, title, snippet, owner_id)
         VALUES($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT(generation, record_id) DO NOTHING`,
        [workspaceId, input.generation, entry.recordId, entry.targetType, entry.title.slice(0, 200), (entry.snippet ?? "").slice(0, 2000), ownerId],
      );
    }
  }
  return row;
}

export async function addArchiveTombstone(
  client: PoolClient,
  workspaceId: string,
  generation: string,
  recordId: string,
): Promise<void> {
  const exists = await client.query("SELECT id FROM tantu.archive_manifests WHERE workspace_id=$1 AND generation=$2", [workspaceId, generation]);
  if (!exists.rowCount) throw new Failure(404, "not_found", "Archive generation not found.");
  await client.query(
    `INSERT INTO tantu.archive_tombstones(workspace_id, generation, record_id)
     VALUES($1, $2, $3)
     ON CONFLICT(generation, record_id) DO NOTHING`,
    [workspaceId, generation, recordId],
  );
}

export async function queryArchive(
  client: PoolClient,
  workspaceId: string,
  generation: string,
  pattern: string,
): Promise<ArchiveQueryResult> {
  const manifest = (
    await client.query<ArchiveManifestRecord>(
      `SELECT
        id,
        workspace_id AS "workspaceId",
        generation,
        stream_hash AS "streamHash",
        sidecar_hash AS "sidecarHash",
        record_count AS "recordCount",
        compressed_bytes AS "compressedBytes",
        uncompressed_bytes AS "uncompressedBytes",
        privacy_compartment AS "privacyCompartment",
        encryption_key_id AS "encryptionKeyId",
        status,
        created_at::text AS "createdAt"
      FROM tantu.archive_manifests
      WHERE workspace_id = $1 AND generation = $2`,
      [workspaceId, generation],
    )
  ).rows[0];

  if (!manifest) {
    throw new Failure(404, "not_found", "Archive generation not found.");
  }

  const tombstones = (
    await client.query<{ record_id: string }>(
      "SELECT record_id FROM tantu.archive_tombstones WHERE workspace_id = $1 AND generation = $2",
      [workspaceId, generation],
    )
  ).rows.map((r) => r.record_id);
  const tombstoneSet = new Set(tombstones);

  const escaped = `%${escapeLikePattern(pattern.trim())}%`;
  const entryMatches = pattern.trim().length > 0
    ? (await client.query<{ recordId: string; targetType: SearchTargetType; title: string; snippet: string }>(
      `SELECT e.record_id AS "recordId", e.target_type AS "targetType", e.title, e.snippet
       FROM tantu.archive_entries e
       WHERE e.workspace_id = $1
         AND e.generation = $2
         AND (e.title ILIKE $3 ESCAPE '\\' OR e.snippet ILIKE $3 ESCAPE '\\')
         AND NOT EXISTS(SELECT 1 FROM tantu.archive_tombstones t WHERE t.workspace_id=$1 AND t.generation=$2 AND t.record_id=e.record_id)
       ORDER BY e.created_at DESC
       LIMIT 100`,
      [workspaceId, generation, escaped],
    )).rows
    : [];

  return {
    state: "complete",
    generation: manifest.generation,
    matchedRecordIds: entryMatches.map((entry) => entry.recordId),
    matches: entryMatches,
    stats: {
      scannedRecords: manifest.recordCount,
      bytesEvaluated: Number(manifest.compressedBytes),
      tombstonesSkipped: tombstoneSet.size,
    },
  };
}
