import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const DB_PATH = path.join(ROOT_DIR, "workspace_index.db");
const IGNORE_DIRS = new Set([".git", ".vercel", "node_modules", "dist", "build", "out", ".vscode", ".idea", "__pycache__", ".venv", "venv"]);
const IGNORE_FILES = new Set(["workspace_index.db", "workspace_index.db-wal", "workspace_index.db-shm", "package-lock.json", ".env", ".env.local", ".clasprc.json", "CREDENTIALS.local.md", "ai_config.json", "sync.config.local.json"]);
const SENSITIVE_FILE_RE = /(?:^\.env(?:\.|$)(?!example$)|\.local\.md$|\.local\.json$|^credentials\.|secret|private\.key$)/i;
const TEXT_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".gs", ".py", ".json", ".md", ".txt", ".css", ".html", ".yml", ".yaml", ".toml", ".sql", ".sh", ".ps1"]);

function openDb() {
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE IF NOT EXISTS files (
      rel_path TEXT PRIMARY KEY,
      group_name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      ext TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      mtime_ms REAL NOT NULL,
      sha256 TEXT NOT NULL,
      line_count INTEGER NOT NULL,
      symbols_json TEXT NOT NULL,
      summary TEXT NOT NULL,
      content TEXT NOT NULL,
      indexed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_files_group ON files(group_name);
  `);
  return db;
}

function walkFiles(dir, result = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) walkFiles(abs, result);
    } else if (entry.isFile()) {
      if (IGNORE_FILES.has(entry.name) || SENSITIVE_FILE_RE.test(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTS.has(ext) || (entry.name.startsWith(".") && entry.name !== ".gitkeep")) {
        result.push(abs);
      }
    }
  }
  return result;
}

function extractSymbolsAndSummary(ext, content) {
  const symbols = [];
  let summary = ext || "file";

  if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".gs"].includes(ext)) {
    for (const m of content.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/gm)) symbols.push(`fn:${m[1]}`);
    for (const m of content.matchAll(/^export\s+const\s+([A-Za-z0-9_$]+)\s*(?::[^=]+)?=/gm)) symbols.push(`export:${m[1]}`);
    summary = `${ext.slice(1).toUpperCase()} (${symbols.length} symbols)`;
  } else if (ext === ".py") {
    for (const m of content.matchAll(/^(?:async\s+)?def\s+([A-Za-z0-9_]+)\s*\(/gm)) symbols.push(`def:${m[1]}`);
    for (const m of content.matchAll(/^class\s+([A-Za-z0-9_]+)/gm)) symbols.push(`class:${m[1]}`);
    summary = `Python (${symbols.length} symbols)`;
  } else if (ext === ".md") {
    const heads = [...content.matchAll(/^#{1,2}\s+(.+)$/gm)].slice(0, 15);
    for (const m of heads) symbols.push(m[1].trim());
    summary = heads[0]?.[1]?.trim() || "Markdown doc";
  } else if (ext === ".json") {
    try {
      const parsed = JSON.parse(content);
      for (const k of Object.keys(parsed).slice(0, 20)) symbols.push(`key:${k}`);
      summary = parsed.name ? `${parsed.name}@${parsed.version || ""}` : "JSON config";
    } catch {
      summary = "JSON file";
    }
  }

  return { symbols: [...new Set(symbols)], summary };
}

function getGroupName(relPath) {
  const parts = relPath.split("/");
  return parts.length > 1 ? parts[0] : "_root";
}

function syncIndex(db, silent = false) {
  const nowIso = new Date().toISOString();
  const absFiles = walkFiles(ROOT_DIR);
  const existingRows = new Map(
    db.prepare("SELECT rel_path, mtime_ms, sha256 FROM files").all().map((r) => [r.rel_path, r])
  );
  const seen = new Set();

  const upsertFile = db.prepare(`
    INSERT INTO files (rel_path, group_name, file_name, ext, size_bytes, mtime_ms, sha256, line_count, symbols_json, summary, content, indexed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(rel_path) DO UPDATE SET
      group_name=excluded.group_name, file_name=excluded.file_name, ext=excluded.ext,
      size_bytes=excluded.size_bytes, mtime_ms=excluded.mtime_ms, sha256=excluded.sha256,
      line_count=excluded.line_count, symbols_json=excluded.symbols_json, summary=excluded.summary,
      content=excluded.content, indexed_at=excluded.indexed_at
  `);

  let added = 0;
  let updated = 0;
  let unchanged = 0;

  db.exec("BEGIN");
  try {
    for (const abs of absFiles) {
      const rel = path.relative(ROOT_DIR, abs).replace(/\\/g, "/");
      seen.add(rel);
      const stat = fs.statSync(abs);
      if (stat.size > 2 * 1024 * 1024) continue; // skip >2MB text blobs
      const prev = existingRows.get(rel);
      if (prev && prev.mtime_ms === stat.mtimeMs) {
        unchanged++;
        continue;
      }

      const content = fs.readFileSync(abs, "utf8");
      const sha256 = crypto.createHash("sha256").update(content).digest("hex");
      if (prev && prev.sha256 === sha256) {
        db.prepare("UPDATE files SET mtime_ms = ?, indexed_at = ? WHERE rel_path = ?").run(stat.mtimeMs, nowIso, rel);
        unchanged++;
        continue;
      }

      const ext = path.extname(abs).toLowerCase() || "(none)";
      const lineCount = content.length === 0 ? 0 : content.split(/\r?\n/).length;
      const { symbols, summary } = extractSymbolsAndSummary(ext, content);

      upsertFile.run(
        rel,
        getGroupName(rel),
        path.basename(abs),
        ext,
        stat.size,
        stat.mtimeMs,
        sha256,
        lineCount,
        JSON.stringify(symbols),
        summary,
        content,
        nowIso
      );
      if (prev) updated++;
      else added++;
    }

    let removed = 0;
    const delStmt = db.prepare("DELETE FROM files WHERE rel_path = ?");
    for (const oldRel of existingRows.keys()) {
      if (!seen.has(oldRel)) {
        delStmt.run(oldRel);
        removed++;
      }
    }

    db.exec("COMMIT");
    const result = { status: "ok", added, updated, unchanged, removed, totalFiles: seen.size };
    if (!silent) console.log(JSON.stringify(result, null, 2));
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function cmdStats(db) {
  const counts = db.prepare("SELECT COUNT(*) AS files, COALESCE(SUM(line_count), 0) AS lines, COALESCE(SUM(size_bytes), 0) AS bytes FROM files").get();
  const groups = db.prepare("SELECT group_name, COUNT(*) AS files, SUM(line_count) AS lines FROM files GROUP BY group_name ORDER BY group_name").all();
  console.log(`Indexed: ${counts.files} files, ${counts.lines} lines, ${counts.bytes} bytes`);
  if (groups.length) console.table(groups);
}

function cmdSearch(db, keyword) {
  const q = `%${keyword}%`;
  const rows = db
    .prepare("SELECT rel_path, line_count, summary, content FROM files WHERE rel_path LIKE ? OR symbols_json LIKE ? OR content LIKE ? ORDER BY rel_path")
    .all(q, q, q);
  console.log(`Found ${rows.length} matching file(s) for "${keyword}":`);
  const lower = keyword.toLowerCase();
  for (const r of rows) {
    const lines = r.content.split(/\r?\n/);
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(lower)) {
        hits.push(`  L${i + 1}: ${lines[i].trim().slice(0, 120)}`);
        if (hits.length >= 3) break;
      }
    }
    console.log(`- ${r.rel_path} (${r.line_count} lines) — ${r.summary}`);
    for (const h of hits) console.log(h);
  }
}

function cmdFile(db, relPath, startLine, endLine) {
  const row = db.prepare("SELECT rel_path, line_count, content FROM files WHERE rel_path = ?").get(relPath.replace(/\\/g, "/"));
  if (!row) {
    console.error(`File not found in index: ${relPath}`);
    process.exit(1);
  }
  const lines = row.content.split(/\r?\n/);
  const s = startLine ? Math.max(1, parseInt(startLine, 10)) : 1;
  const e = endLine ? Math.min(lines.length, parseInt(endLine, 10)) : lines.length;
  for (let i = s; i <= e; i++) console.log(`${i}: ${lines[i - 1]}`);
}

function cmdHook(db, hookType) {
  if (hookType === "session_start") {
    const res = syncIndex(db, true);
    const memPath = fs.existsSync(path.join(ROOT_DIR, "MEMORY.md"))
      ? path.join(ROOT_DIR, "MEMORY.md")
      : path.join(ROOT_DIR, "_workspace", "MEMORY.md");
    console.log(`[workspace_index] ${res.totalFiles} files synced (+${res.added}/~${res.updated}/-${res.removed})`);
    if (fs.existsSync(memPath)) {
      console.log(fs.readFileSync(memPath, "utf8").trim());
    }
  } else if (hookType === "stop") {
    syncIndex(db, true);
  }
}

const [, , cmd = "sync", ...args] = process.argv;
const db = openDb();
try {
  if (cmd === "sync") syncIndex(db);
  else if (cmd === "stats") cmdStats(db);
  else if (cmd === "search") cmdSearch(db, args.join(" "));
  else if (cmd === "file") cmdFile(db, args[0], args[1], args[2]);
  else if (cmd === "--hook") cmdHook(db, args[0]);
  else {
    console.error("Usage: node scripts/db-index.mjs <sync|stats|search <keyword>|file <rel_path> [start] [end]|--hook <session_start|stop>>");
    process.exit(1);
  }
} finally {
  try { db.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch {}
  db.close();
}
