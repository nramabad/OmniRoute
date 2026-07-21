#!/usr/bin/env bun
/**
 * Bun runtime entry for OmniRoute — replaces run-standalone.mjs for Bun-based Docker images.
 *
 * Differences from run-standalone.mjs:
 *   - Spawns `bun` instead of `node`
 *   - No --max-old-space-size (Bun uses JavaScriptCore, not V8)
 *   - OMNIROUTE_MEMORY_MB is respected but mapped to Bun's --max-old-space-size
 *     (Bun accepts it as a no-op for Node compat; keep for consistency)
 */

import { existsSync } from "node:fs";
import { resolveRuntimePorts, withRuntimePortEnv } from "../build/runtime-env.mjs";
import { bootstrapEnv } from "../build/bootstrap-env.mjs";
import { spawn } from "node:child_process";

const env = bootstrapEnv();
const runtimePorts = resolveRuntimePorts(env);
const childEnv = withRuntimePortEnv(env, runtimePorts);

// Bun doesn't use V8 so --max-old-space-size is a no-op, but we keep it
// for environment compatibility with Node-based tooling.
const memoryMb = childEnv.OMNIROUTE_MEMORY_MB || "1024";
childEnv.NODE_OPTIONS =
  `${childEnv.NODE_OPTIONS || ""} --max-old-space-size=${memoryMb}`.trim();

// Prefer the WS-aware wrapper over the bare Next standalone server.js
const entry = existsSync("server-ws.mjs") ? "server-ws.mjs" : "server.js";

console.log(`[bun] Starting OmniRoute with entry: ${entry}`);
console.log(`[bun] Bun version: ${Bun.version}`);

const child = spawn("bun", ["run", entry], {
  stdio: "inherit",
  env: childEnv,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
