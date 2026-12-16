#!/usr/bin/env node
/**
 * Run the studio and the worker together, forwarding signals so Ctrl-C stops
 * both. Kept dependency-free so `npm run dev` works straight after install.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// import.meta.dirname added in Node 20; fall back for Node 18
const __dirname = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));

// Re-exec under fnm's latest Node when the current version is too old.
// Turbopack spawns workers via process.execPath, so the launcher itself must
// be the right Node — injecting PATH is not enough.
{
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) {
    const fnmDir = process.env.FNM_DIR
      ?? path.join(os.homedir(), ".local", "share", "fnm");
    const versionsDir = path.join(fnmDir, "node-versions");
    if (fs.existsSync(versionsDir)) {
      const latest = fs.readdirSync(versionsDir)
        .filter(v => Number(v.replace(/^v/, "").split(".")[0]) >= 22)
        .sort().reverse()[0];
      if (latest) {
        const node22 = path.join(versionsDir, latest, "installation", "bin", "node");
        if (fs.existsSync(node22)) {
          const result = spawnSync(node22, process.argv.slice(1), {
            stdio: "inherit",
            env: { ...process.env, PATH: `${path.dirname(node22)}:${process.env.PATH}` },
          });
          process.exit(result.status ?? 0);
        }
      }
    }
  }
}

/**
 * Load `.env` before spawning either half.
 *
 * The engine loads it too, but too late for `PORT`: the studio's npm script
 * expands `${PORT:-3100}` in the shell, which only sees what this process
 * passes down. Shell variables still win over the file.
 */
const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) {
  try {
    if (typeof process.loadEnvFile === "function") {
      process.loadEnvFile(envFile);
    } else {
      for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq === -1) continue;
        const key = trimmed.slice(0, eq).trim();
        const val = trimmed.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
        if (!(key in process.env)) process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn(`could not read ${envFile}: ${err.message}`);
  }
}

const prod = process.argv.includes("--prod");

const procs = [
  {
    name: "web",
    color: "36",
    args: prod
      ? ["run", "start", "--workspace", "@filmwright/studio"]
      : ["run", "dev", "--workspace", "@filmwright/studio"],
  },
  {
    name: "worker",
    color: "35",
    args: prod
      ? ["run", "start", "--workspace", "@filmwright/engine"]
      : ["run", "dev", "--workspace", "@filmwright/engine"],
  },
];

const children = [];
let stopping = false;

for (const { name, color, args } of procs) {
  const child = spawn("npm", args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });
  children.push(child);

  const label = `\u001b[${color}m${name.padEnd(6)}\u001b[0m │ `;
  const pipe = (stream) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) process.stdout.write(label + line + "\n");
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);

  child.on("exit", (code) => {
    if (stopping) return;
    process.stdout.write(`${label}exited with code ${code}\n`);
    shutdown(code ?? 1);
  });
}

function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 400);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(0));
}
