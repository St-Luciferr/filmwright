import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function newest(dir, ...rest) {
  if (!fs.existsSync(dir)) return null;
  const rank = (s) => (s.match(/\d+/g) ?? []).map(Number);
  const cmp = (a, b) => {
    const [x, y] = [rank(a), rank(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return (y[i] ?? 0) - (x[i] ?? 0);
    return 0;
  };
  for (const d of fs.readdirSync(dir).filter((d) => rest[0].test(d)).sort(cmp)) {
    for (const file of rest.slice(1)) if (fs.existsSync(path.join(dir, d, file))) return path.join(dir, d, file);
  }
  return null;
}

/** A browser already on this machine: the one that renders, or Playwright's. */
export function findBrowser(headed) {
  const declared = process.env.FILMWRIGHT_BROWSER;
  if (declared && fs.existsSync(declared)) return declared;
  const cache = path.join(os.homedir(), ".cache");
  const playwright = path.join(cache, "ms-playwright");
  const system = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  const full =
    newest(playwright, /^chromium-\d/, "chrome-linux64/chrome", "chrome-linux/chrome") ?? system.find((f) => fs.existsSync(f)) ?? null;
  if (headed) return full;
  return (
    newest(path.join(cache, "hyperframes/chrome/chrome-headless-shell"), /./, "chrome-headless-shell-linux64/chrome-headless-shell") ??
    newest(playwright, /^chromium_headless_shell-/, "chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux/headless_shell") ??
    full
  );
}
