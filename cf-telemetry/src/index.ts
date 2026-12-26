interface Env {
  DB: D1Database;
  READ_LOG_TOKEN: string;
}

const MAX_BODY_BYTES = 32768;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_SEC = 300;
const ALLOWED_STATUSES = new Set(["OK", "WARN", "ABORTED", "NEW", "TEST_OK"]);

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function clip(val: unknown, maxLen: number): string {
  const s = String(val == null ? "" : val).trim();
  return s.length > maxLen ? s.slice(0, maxLen) + "…" : s;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifySecret(provided: string, expected: string): Promise<boolean> {
  if (!expected || !provided) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function extractToken(request: Request, url: URL): string {
  const auth = request.headers.get("Authorization") || "";
  if (auth.startsWith("Bearer ")) {
    return auth.slice(7).trim();
  }
  return (url.searchParams.get("token") || "").trim();
}

async function checkIpRateLimit(db: D1Database, ipHash: string): Promise<boolean> {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowBucket = Math.floor(nowSec / RATE_LIMIT_WINDOW_SEC);
  const bucketKey = `${ipHash}:${windowBucket}`;
  const expiresAt = (windowBucket + 2) * RATE_LIMIT_WINDOW_SEC;

  const row = await db
    .prepare(
      `INSERT INTO rate_limits (bucket_key, count, expires_at)
       VALUES (?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET count = count + 1
       RETURNING count`
    )
    .bind(bucketKey, expiresAt)
    .first<{ count: number }>();

  return Number(row?.count || 0) <= RATE_LIMIT_MAX;
}

async function handleIngest(request: Request, env: Env): Promise<Response> {
  const cl = Number(request.headers.get("Content-Length") || "0");
  if (Number.isFinite(cl) && cl > MAX_BODY_BYTES) {
    return json({ ok: false, error: "Oversized payload" }, 413);
  }

  const rawBody = await request.text();
  if (!rawBody || rawBody.length > MAX_BODY_BYTES) {
    return json({ ok: false, error: "Empty or oversized payload" }, 400);
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = (await sha256Hex(ip)).slice(0, 16);
  const allowed = await checkIpRateLimit(env.DB, ipHash);
  if (!allowed) {
    return json({ ok: false, error: "Rate limit exceeded" }, 429);
  }

  const source = clip(payload.source || "unknown", 40);
  const rawStatus = String(payload.status || "").trim().toUpperCase();
  const status = ALLOWED_STATUSES.has(rawStatus)
    ? rawStatus
    : source === "test_ping"
      ? "TEST_OK"
      : "NEW";

  const contextStr =
    typeof payload.context === "string"
      ? payload.context
      : JSON.stringify(payload.context || {});

  const res = await env.DB.prepare(
    `INSERT INTO logs (version, machine_id, source, step, message, misa_path, viewport, context_json, status, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      clip(payload.version || "", 20),
      clip(payload.machineId || "", 30),
      source,
      clip(payload.step || "", 80),
      clip(payload.message || "", 800),
      clip(payload.misaPath || "", 120),
      clip(payload.viewport || "", 30),
      clip(contextStr, 3500),
      status,
      ipHash
    )
    .run();

  return json({ ok: true, row: res.meta?.last_row_id ?? null });
}

async function handleRecent(request: Request, url: URL, env: Env): Promise<Response> {
  if (!env.READ_LOG_TOKEN) {
    return json({ ok: false, error: "READ_LOG_TOKEN is not configured" }, 500);
  }
  const ok = await verifySecret(extractToken(request, url), env.READ_LOG_TOKEN);
  if (!ok) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 20));
  const version = (url.searchParams.get("version") || "").trim();
  const source = (url.searchParams.get("source") || "").trim();
  const status = (url.searchParams.get("status") || "").trim().toUpperCase();
  const machineId = (url.searchParams.get("machineId") || "").trim();

  const clauses: string[] = [];
  const params: unknown[] = [];
  if (version) {
    clauses.push("version = ?");
    params.push(version);
  }
  if (source) {
    clauses.push("source = ?");
    params.push(source);
  }
  if (status) {
    clauses.push("status = ?");
    params.push(status);
  }
  if (machineId) {
    clauses.push("machine_id = ?");
    params.push(machineId);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const countRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM logs ${where}`)
    .bind(...params)
    .first<{ cnt: number }>();

  const rowsRes = await env.DB.prepare(
    `SELECT id, created_at, version, machine_id, source, step, message, misa_path, viewport, context_json, status
     FROM logs ${where}
     ORDER BY id DESC
     LIMIT ?`
  )
    .bind(...params, limit)
    .all<{
      id: number;
      created_at: string;
      version: string;
      machine_id: string;
      source: string;
      step: string;
      message: string;
      misa_path: string;
      viewport: string;
      context_json: string;
      status: string;
    }>();

  const rows = (rowsRes.results || [])
    .slice()
    .reverse()
    .map((r) => ({
      Timestamp: r.created_at,
      Version: r.version,
      MachineId: r.machine_id,
      Source: r.source,
      Step: r.step,
      ErrorMessage: r.message,
      MisaPath: r.misa_path,
      Viewport: r.viewport,
      ContextJSON: r.context_json,
      Status: r.status,
    }));

  return json({ ok: true, totalRows: Number(countRow?.cnt || 0), rows });
}

async function handleStats(request: Request, url: URL, env: Env): Promise<Response> {
  if (!env.READ_LOG_TOKEN) {
    return json({ ok: false, error: "READ_LOG_TOKEN is not configured" }, 500);
  }
  const ok = await verifySecret(extractToken(request, url), env.READ_LOG_TOKEN);
  if (!ok) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  const [byVersion, bySource, topErrors] = await Promise.all([
    env.DB.prepare(
      `SELECT version, status, COUNT(*) AS count
       FROM logs
       WHERE created_at >= datetime('now', '-30 days')
       GROUP BY version, status
       ORDER BY count DESC`
    ).all(),
    env.DB.prepare(
      `SELECT source, COUNT(*) AS count
       FROM logs
       WHERE created_at >= datetime('now', '-30 days')
       GROUP BY source
       ORDER BY count DESC`
    ).all(),
    env.DB.prepare(
      `SELECT version, source, message, COUNT(*) AS count, MAX(created_at) AS last_seen
       FROM logs
       WHERE created_at >= datetime('now', '-30 days') AND status = 'NEW' AND source != 'test_ping'
       GROUP BY version, source, message
       ORDER BY count DESC
       LIMIT 10`
    ).all(),
  ]);

  return json({
    ok: true,
    windowDays: 30,
    byVersion: byVersion.results || [],
    bySource: bySource.results || [],
    topErrors: topErrors.results || [],
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const action = (url.searchParams.get("action") || "").trim();

    try {
      if (request.method === "POST" && (url.pathname === "/" || url.pathname === "/ingest")) {
        return await handleIngest(request, env);
      }
      if (request.method === "GET") {
        if (action === "recent" || url.pathname === "/recent") {
          return await handleRecent(request, url, env);
        }
        if (action === "stats" || url.pathname === "/stats") {
          return await handleStats(request, url, env);
        }
        if (url.pathname === "/") {
          return json({
            ok: true,
            service: "misa-vnpay-telemetry-cf",
            time: new Date().toISOString(),
          });
        }
      }
      return json({ ok: false, error: "Not found" }, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(JSON.stringify({ message: "worker_unhandled_error", error: msg }));
      return json({ ok: false, error: "Internal server error" }, 500);
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const nowSec = Math.floor(Date.now() / 1000);
    ctx.waitUntil(
      Promise.all([
        env.DB.prepare("DELETE FROM logs WHERE created_at < datetime('now', '-90 days')").run(),
        env.DB.prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(nowSec).run(),
      ])
    );
  },
} satisfies ExportedHandler<Env>;
