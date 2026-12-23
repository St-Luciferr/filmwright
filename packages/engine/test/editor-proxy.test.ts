import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PROXY = path.resolve(__dirname, "../../../scripts/editor-proxy.mjs");

/** A stand-in for the Studio: one HTML page and one JSON route. */
let studio: http.Server;
let proxy: ChildProcess;
let port: number;

const get = (pathname: string, host = `localhost:${port}`, extra: http.OutgoingHttpHeaders = {}) =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: pathname, headers: { host, ...extra } }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      })
      .on("error", reject);
  });

beforeAll(async () => {
  studio = http.createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "content-type": "text/html", "x-frame-options": "DENY" });
      res.end("<!doctype html><html><head><title>HyperFrames Studio</title></head><body></body></html>");
    } else {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ host: req.headers.host, origin: req.headers.origin, referer: req.headers.referer }));
    }
  });
  await new Promise<void>((r) => studio.listen(0, "127.0.0.1", r));
  const upstream = (studio.address() as AddressInfo).port;
  port = upstream + 1;
  proxy = spawn(process.execPath, [PROXY, "--upstream", String(upstream), "--port", String(port), "--embedder", "http://localhost:3100"]);
  for (let i = 0; i < 40; i++) {
    try {
      await get("/x");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
});

afterAll(() => {
  proxy?.kill();
  studio?.close();
});

describe("editor proxy", () => {
  it("injects the theme default and the chrome hider ahead of the Studio's own scripts", async () => {
    const res = await get("/");
    expect(res.body).toMatch(/<head><script>[\s\S]*hf-studio-ui-preferences[\s\S]*header-export[\s\S]*<\/script><title>/);
  });

  it("lets only the studio frame it", async () => {
    const res = await get("/");
    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'self' http://localhost:3100");
    expect(res.headers["x-frame-options"]).toBeUndefined();
  });

  it("passes everything else through, addressed to the Studio", async () => {
    const res = await get("/api/projects");
    expect(JSON.parse(res.body).host).toMatch(/^127\.0\.0\.1:\d+$/);
  });

  it("names the Studio as the origin of its own page's requests, and leaves any other origin alone", async () => {
    const own = `http://localhost:${port}`;
    const ours = JSON.parse((await get("/x", undefined, { origin: own, referer: `${own}/a?b` })).body);
    expect(ours.origin).toBe(`http://${ours.host}`);
    expect(ours.referer).toBe(`http://${ours.host}/a?b`);
    const other = "http://attacker.example";
    const theirs = JSON.parse((await get("/x", undefined, { origin: other, referer: `${other}/` })).body);
    expect(theirs).toMatchObject({ origin: other, referer: `${other}/` });
  });

  it("refuses a request addressed to any other name (DNS rebinding)", async () => {
    expect((await get("/api/projects", "attacker.example")).status).toBe(403);
  });
});
