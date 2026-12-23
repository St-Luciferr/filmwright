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

// Re-exec under the newest Node that nvm or fnm has when this one is too old for
// HyperFrames. Turbopack spawns workers via process.execPath, so the launcher
// itself must be the right Node — injecting PATH is not enough.
{
  const parse = (v) => v.replace(/^v/, "").split(".").map(Number);
  const enough = ([major, minor]) => major > 22 || (major === 22 && minor >= 19);
  if (!enough(parse(process.versions.node))) {
    const home = os.homedir();
    const roots = [
      [path.join(process.env.NVM_DIR ?? path.join(home, ".nvm"), "versions", "node"), "bin"],
      [path.join(process.env.FNM_DIR ?? path.join(home, ".local", "share", "fnm"), "node-versions"), "installation/bin"],
    ];
    const newest = roots
      .flatMap(([dir, bin]) =>
        fs.existsSync(dir)
          ? fs.readdirSync(dir).map((v) => ({ version: parse(v), node: path.join(dir, v, bin, "node") }))
          : [],
      )
      .filter((c) => enough(c.version) && fs.existsSync(c.node))
      .sort((a, b) => b.version[0] - a.version[0] || b.version[1] - a.version[1] || b.version[2] - a.version[2])[0];
    if (newest) {
      console.log(`Node ${process.version} is too old for HyperFrames; using v${newest.version.join(".")}.`);
      const result = spawnSync(newest.node, process.argv.slice(1), {
        stdio: "inherit",
        env: { ...process.env, PATH: `${path.dirname(newest.node)}:${process.env.PATH}` },
      });
      process.exit(result.status ?? 0);
    }
    console.warn(`Node ${process.version} is too old: HyperFrames needs 22.19 or newer.`);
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
