import os from "os";
import path from "path";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);

const getOmpDir = () => path.join(os.homedir(), ".omp", "agent");
const getOmpDbPath = () => path.join(getOmpDir(), "agent.db");

// Ensure directory exists
if (!fs.existsSync(getOmpDir())) {
  fs.mkdirSync(getOmpDir(), { recursive: true });
}

// Async sql.js initialization for Bun
let sqlJsInstance: Awaited<ReturnType<(typeof import("sql.js"))["default"]>> | null = null;
async function loadSqlJs() {
  if (sqlJsInstance) return sqlJsInstance;

  // Bun: sql.js default export is a factory returning a Promise
  try {
    const sqlFactory = require("sql.js") as { default(): Promise<{ Database: typeof import("sql.js").Database }> };
    const SQL = sqlFactory.default ?? sqlFactory;
    sqlJsInstance = await SQL();
    return sqlJsInstance;
  } catch (err) {
    console.error("[omp] Failed to load sql.js:", err);
    throw err;
  }
}

/**
 * Get OMP credentials for a provider.
 * Async to support both better-sqlite3 (Node) and sql.js WASM (Bun).
 */
export async function getOmpCredentials(providerId: string) {
  const dbPath = getOmpDbPath();

  if (process.versions.bun) {
    // Bun runtime — use sql.js WASM
    const SQL = await loadSqlJs();
    try {
      const fileData = fs.readFileSync(dbPath);
      const db = new SQL.Database(fileData);
      const stmt = db.prepare(
        "SELECT data FROM auth_credentials WHERE provider = ? AND credential_type = 'api_key'"
      );
      const row = stmt.get([providerId]) as { data: string } | undefined;
      db.close();

      if (row?.data) {
        const parsed = JSON.parse(row.data);
        return { hasOmniRoute: true, baseUrl: parsed.baseUrl || null, apiKey: parsed.apiKey || null };
      }
      return { hasOmniRoute: false, baseUrl: null, apiKey: null };
    } catch {
      return { hasOmniRoute: false, baseUrl: null, apiKey: null };
    }
  }

  // Node.js runtime — use better-sqlite3
  try {
    const Database = require("better-sqlite3");
    const db = new Database(dbPath, { readonly: true });
    const row = db
      .prepare(
        "SELECT data FROM auth_credentials WHERE provider = ? AND credential_type = 'api_key'"
      )
      .get(providerId) as { data: string } | undefined;
    db.close();

    if (row?.data) {
      const parsed = JSON.parse(row.data);
      return { hasOmniRoute: true, baseUrl: parsed.baseUrl || null, apiKey: parsed.apiKey || null };
    }
    return { hasOmniRoute: false, baseUrl: null, apiKey: null };
  } catch {
    return { hasOmniRoute: false, baseUrl: null, apiKey: null };
  }
}

/**
 * Save OMP credentials for a provider.
 * Async to support both better-sqlite3 (Node) and sql.js WASM (Bun).
 */
export async function saveOmpCredentials(providerId: string, apiKey: string, baseUrl: string) {
  const dbPath = getOmpDbPath();
  const now = Math.floor(Date.now() / 1000);

  if (process.versions.bun) {
    // Bun runtime — use sql.js WASM
    const SQL = await loadSqlJs();
    try {
      let fileData: Buffer | null = null;
      if (fs.existsSync(dbPath)) {
        fileData = fs.readFileSync(dbPath);
      }
      const db = new SQL.Database(fileData);

      db.run("DELETE FROM auth_credentials WHERE provider = ?", [providerId]);
      db.run(
        "INSERT INTO auth_credentials (provider, credential_type, data, disabled_cause, identity_key, created_at, updated_at) VALUES (?, ?, ?, NULL, NULL, ?, ?)",
        [providerId, "api_key", JSON.stringify({ apiKey, baseUrl }), now, now]
      );

      // Write the updated database back to disk
      const data = db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(dbPath, buffer);
      db.close();
    } catch (err) {
      console.error("[omp] Failed to save credentials:", err);
      throw err;
    }
    return;
  }

  // Node.js runtime — use better-sqlite3
  const Database = require("better-sqlite3");
  const db = new Database(dbPath);

  db.prepare("DELETE FROM auth_credentials WHERE provider = ?").run(providerId);
  db.prepare(
    "INSERT INTO auth_credentials (provider, credential_type, data, disabled_cause, identity_key, created_at, updated_at) VALUES (?, ?, ?, NULL, NULL, ?, ?)"
  ).run(providerId, "api_key", JSON.stringify({ apiKey, baseUrl }), now, now);

  db.close();
}

/**
 * Delete OMP credentials for a provider.
 * Async to support both better-sqlite3 (Node) and sql.js WASM (Bun).
 */
export async function deleteOmpCredentials(providerId: string) {
  const dbPath = getOmpDbPath();

  if (process.versions.bun) {
    // Bun runtime — use sql.js WASM
    const SQL = await loadSqlJs();
    try {
      const fileData = fs.readFileSync(dbPath);
      const db = new SQL.Database(fileData);

      db.run("DELETE FROM auth_credentials WHERE provider = ?", [providerId]);

      // Write the updated database back to disk
      const data = db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(dbPath, buffer);
      db.close();
    } catch (err) {
      console.error("[omp] Failed to delete credentials:", err);
      throw err;
    }
    return;
  }

  // Node.js runtime — use better-sqlite3
  const Database = require("better-sqlite3");
  const db = new Database(dbPath);
  db.prepare("DELETE FROM auth_credentials WHERE provider = ?").run(providerId);
  db.close();
}
