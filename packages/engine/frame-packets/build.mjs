#!/usr/bin/env node
// Splits STORYBOARD.md into one packet per frame, plus the shared worker role.
//
//   node build.mjs --project DIR [--storyboard FILE]
//
// Adapted from HyperFrames 0.8.153 (Apache-2.0); see README.md and LICENSE.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const MAX_PACKET_BYTES = 48_000;
function field(block, name) {
  return block.match(new RegExp(`^-\\s+${name}:\\s*(.+)$`, "im"))?.[1]?.trim() ?? null;
}

function splitFrames(storyboard) {
  const matches = [...storyboard.matchAll(/^## Frame\s+([^\n]+)$/gm)];
  return matches.map((match, i) => ({
    heading: match[1].trim(),
    block: storyboard.slice(match.index, matches[i + 1]?.index ?? storyboard.length).trim(),
  }));
}

/**
 * Where a worker finds the look. Usually `frame.md`; a project without one puts
 * it above the first frame of STORYBOARD.md, which workers are told not to open,
 * so it travels in the packet instead.
 */
function designTruth(storyboard, projectDir) {
  const tokens = join(projectDir, "frame.md");
  if (existsSync(tokens)) return { line: `- Design truth: ${tokens}`, section: "" };
  const direction = storyboard.slice(0, storyboard.search(/^## Frame\s/m)).trim();
  return {
    line: "- Design truth: the global direction below (this project has no frame.md)",
    section: direction ? `\n## Global direction\n\n${direction}\n` : "",
  };
}

function packetFor(frame, projectDir, look) {
  const src = field(frame.block, "src");
  if (!src) throw new Error(`${frame.heading}: missing src`);
  const id = basename(src).replace(/\.html?$/i, "");
  // Older storyboards name templates from a library that no longer exists; the
  // name alone would only send a worker looking for it.
  const block = frame.block.replace(/^-\s+(blueprint|rules):.*\n?/gim, "").trim();
  const packet = `# Frame packet: ${id}

## Project inputs

- Project: ${projectDir}
${look.line}
${look.section}
## Assigned storyboard block

${block}
`;
  const bytes = Buffer.byteLength(packet);
  if (bytes > MAX_PACKET_BYTES) {
    throw new Error(`${id}: frame packet is ${bytes} bytes (limit ${MAX_PACKET_BYTES})`);
  }
  return { id, packet, bytes };
}

function flag(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

try {
  const projectDir = resolve(flag("project") ?? ".");
  const storyboard = readFileSync(
    resolve(flag("storyboard") ?? join(projectDir, "STORYBOARD.md")),
    "utf8",
  );
  const frames = splitFrames(storyboard);
  if (!frames.length) throw new Error("STORYBOARD.md has no frame blocks");
  // All packets are built before any is written, so a bad block leaves none behind.
  const look = designTruth(storyboard, projectDir);
  const packets = frames.map((f) => packetFor(f, projectDir, look));
  const role = `${readFileSync(join(here, "worker-role.md"), "utf8").trim()}\n`;

  const outDir = join(projectDir, ".hyperframes", "frame-packets");
  mkdirSync(outDir, { recursive: true });
  for (const { id, packet } of packets) writeFileSync(join(outDir, `${id}.md`), packet);
  writeFileSync(join(outDir, "_role.md"), role);
  console.log(`✓ frame packets: ${packets.length}, worker role ${Buffer.byteLength(role)} bytes`);
} catch (error) {
  console.error(`✗ frame packets: ${error.message}`);
  process.exit(1);
}
