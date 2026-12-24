import { spawn } from "node:child_process";
import { config } from "./config";
import { childEnv } from "./env";

/**
 * Tell the person a run needs them, or has finished, when they are not looking.
 *
 * A run takes half an hour and stops for a decision three times. Six runs in a
 * row sat at a review for over an hour because nothing said they were waiting.
 *
 * Two channels. The desktop one is on by default and stays on this machine. The
 * other posts to a URL the person sets themselves (an ntfy topic reaches a
 * phone); it is off until then, because it sends the project's name out.
 *
 * Neither may ever affect a run: every failure here is swallowed.
 */
export type Notice = { title: string; body: string; urgent?: boolean };

/** Notification daemons read the body as markup. */
const plain = (s: string) =>
  s.replace(/\s+/g, " ").trim().slice(0, 220).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The command that shows a desktop notification here, or null. */
export function desktopCommand(
  notice: Notice,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } | null {
  if (platform === "linux") {
    return {
      command: "notify-send",
      // `--` ends the options: a title or body may start with a dash.
      args: ["-a", "filmwright", "-u", notice.urgent ? "critical" : "normal", "--", plain(notice.title), plain(notice.body)],
    };
  }
  if (platform === "darwin") {
    // Passed as arguments, never spliced into the script.
    return {
      command: "osascript",
      args: [
        "-e", "on run argv",
        "-e", "display notification (item 2 of argv) with title (item 1 of argv)",
        "-e", "end run",
        "--", notice.title.slice(0, 120), notice.body.slice(0, 220),
      ],
    };
  }
  return null;
}

export function notify(notice: Notice): void {
  if (config.notifyDesktop) {
    const desktop = desktopCommand(notice);
    if (desktop) {
      try {
        const child = spawn(desktop.command, desktop.args, {
          stdio: "ignore",
          detached: true,
          env: childEnv(),
        });
        child.on("error", () => {});
        child.unref();
      } catch {
        // No notification daemon; the studio still shows it.
      }
    }
  }
  if (config.notifyUrl) {
    void fetch(config.notifyUrl, {
      method: "POST",
      headers: { "content-type": "text/plain; charset=utf-8", ...(notice.urgent ? { priority: "high" } : {}) },
      body: `${notice.title}\n${notice.body}`.slice(0, 1000),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
}
