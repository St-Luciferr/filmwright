#!/usr/bin/env node
/**
 * Serve HyperFrames' Studio inside filmwright.
 *
 *   node scripts/editor-proxy.mjs --upstream 3320 --port 3321 --embedder http://localhost:3100
 *
 * The studio embeds the timeline editor in its own page (`/jobs/<id>/edit`)
 * rather than sending people to a second app. The Studio has no embed mode, and
 * a page cannot style a frame from another origin, so this sits in front of it
 * on its own port and changes three things about what it serves:
 *
 * - **The page.** Into the Studio's HTML it injects a dark-theme default and a
 *   small script that hides HeyGen's own chrome: the header (Export, "Edit with
 *   Framey", the desktop-app link) and the agent prompts, which go to HeyGen's
 *   account rather than to this platform's agent. Everything else — tracks,
 *   canvas, inspector, undo — is the Studio, unchanged.
 * - **Who may frame it.** `frame-ancestors` is the studio's own origins only.
 * - **Who it answers.** Only requests addressed to localhost. The Studio itself
 *   answers any `Host`, which is what a DNS-rebinding page relies on.
 *
 * Everything else is passed through untouched, including its event stream and
 * websocket upgrades. It exits when the Studio stops answering, so a stopped
 * editor never leaves this behind.
 */
import http from "node:http";
import net from "node:net";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const upstream = Number(arg("upstream"));
const port = Number(arg("port"));
const embedders = arg("embedder", "http://localhost:3100").split(",").filter(Boolean);
if (!upstream || !port) {
  console.error("usage: editor-proxy.mjs --upstream <port> --port <port> [--embedder <origin,...>]");
  process.exit(2);
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const hostOk = (host = "") => LOCAL.has(host.replace(/:\d+$/, "").toLowerCase());

/** Runs before the Studio's own boot script, which reads the theme before first paint. */
const INJECT = `<script>
try {
  var k = "hf-studio-ui-preferences", v = JSON.parse(localStorage.getItem(k) || "{}");
  if (!v.theme) { v.theme = "dark"; localStorage.setItem(k, JSON.stringify(v)); }
} catch (e) {}
(function () {
  function hide() {
    var ex = document.querySelector('[data-testid="header-export"]');
    var bar = ex && ex.closest(".h-10");
    if (bar && bar.style.display !== "none") bar.style.display = "none";
    var boxes = document.querySelectorAll("div");
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i], t = b.textContent || "";
      if (t.length < 120 && t.indexOf("Describe a change to the agent") >= 0 &&
          t.indexOf("Record a gesture") >= 0 && b.style.display !== "none") b.style.display = "none";
    }
    // From 0.10 the prompts are a list of buttons in the empty inspector.
    var buttons = document.querySelectorAll("button");
    for (var j = 0; j < buttons.length; j++) {
      var list = buttons[j].parentElement, u = list ? list.textContent || "" : "";
      if ((buttons[j].textContent || "").indexOf("Describe a change to the agent") === 0 &&
          u.length < 250 && u.indexOf("Browse the motion library") >= 0 &&
          list.style.display !== "none") list.style.display = "none";
    }
  }
  var queued = false;
  new MutationObserver(function () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; hide(); });
  }).observe(document, { childList: true, subtree: true });
})();
</script>`;

/**
 * The request's headers as the Studio expects them. It compares `Origin` and
 * `Referer` with its own address, so those naming this proxy are translated
 * along with `Host`. Any other origin goes through as it is, to be refused.
 */
function upstreamHeaders(given) {
  const headers = { ...given, host: `127.0.0.1:${upstream}` };
  const own = `http://${given.host}`.toLowerCase();
  const theirs = `http://127.0.0.1:${upstream}`;
  if (headers.origin?.toLowerCase() === own) headers.origin = theirs;
  if (headers.referer?.toLowerCase().startsWith(`${own}/`)) {
    headers.referer = theirs + headers.referer.slice(own.length);
  }
  return headers;
}

function forbidden(res, why) {
  res.writeHead(403, { "content-type": "text/plain" });
  res.end(why);
}

const server = http.createServer((req, res) => {
  if (!hostOk(req.headers.host)) return forbidden(res, "This editor only answers localhost.");
  const headers = upstreamHeaders(req.headers);
  // The page is rewritten, so ask for it uncompressed.
  delete headers["accept-encoding"];
  const up = http.request(
    { host: "127.0.0.1", port: upstream, method: req.method, path: req.url, headers },
    (ur) => {
      const out = { ...ur.headers };
      // 'self': the Studio frames its own composition preview.
      out["content-security-policy"] = `frame-ancestors 'self' ${embedders.join(" ")}`;
      delete out["x-frame-options"];
      const html = /text\/html/i.test(ur.headers["content-type"] ?? "");
      if (!html) {
        res.writeHead(ur.statusCode ?? 502, out);
        ur.pipe(res);
        return;
      }
      const chunks = [];
      ur.on("data", (c) => chunks.push(c));
      ur.on("end", () => {
        let body = Buffer.concat(chunks).toString("utf8");
        body = /<head[^>]*>/i.test(body)
          ? body.replace(/<head[^>]*>/i, (m) => `${m}${INJECT}`)
          : `${INJECT}${body}`;
        delete out["content-length"];
        delete out["content-encoding"];
        delete out.etag;
        res.writeHead(ur.statusCode ?? 200, out);
        res.end(body);
      });
    },
  );
  up.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("The editor is not running.");
  });
  req.pipe(up);
});

server.on("upgrade", (req, socket, head) => {
  if (!hostOk(req.headers.host)) return socket.destroy();
  const up = net.connect(upstream, "127.0.0.1", () => {
    const sent = upstreamHeaders(req.headers);
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      const rewritten = /^(host|origin|referer)$/i.test(name) ? sent[name.toLowerCase()] : undefined;
      lines.push(`${name}: ${rewritten ?? req.rawHeaders[i + 1]}`);
    }
    up.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});

server.listen(port, "127.0.0.1");

// Leave with the Studio: three missed checks in a row and there is nothing to serve.
let missed = 0;
setInterval(() => {
  const r = http.get({ host: "127.0.0.1", port: upstream, path: "/__hyperframes_config", timeout: 2000 }, (res) => {
    res.resume();
    missed = 0;
  });
  r.on("timeout", () => r.destroy());
  r.on("error", () => {
    if (++missed >= 3) process.exit(0);
  });
}, 5000);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
