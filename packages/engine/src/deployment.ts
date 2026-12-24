/**
 * Where this copy of the studio runs, and what that permits.
 *
 * The only place `FILMWRIGHT_DEPLOYMENT` is read. Everything else asks for a
 * named behaviour from here (`config.attachByPath`), so a later difference
 * between local and hosted is one more line in `behaviours`.
 */
export const DEPLOYMENTS = ["local", "hosted"] as const;
export type Deployment = (typeof DEPLOYMENTS)[number];

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\])$/i;

/** Whether other machines may be able to reach the studio, going by its own settings. */
function reachable(env: NodeJS.ProcessEnv): boolean {
  return [env.HOST ?? "", ...(env.FILMWRIGHT_ALLOWED_HOSTS ?? "").split(",")]
    .map((h) => h.trim())
    .some((h) => h && !LOOPBACK.test(h));
}

/**
 * Unset, it follows how the studio is exposed, so forgetting it on a server does
 * not open that server's disk. A value that is not understood is `hosted`.
 */
export function readDeployment(env: NodeJS.ProcessEnv): { deployment: Deployment; warning?: string } {
  const raw = env.FILMWRIGHT_DEPLOYMENT?.trim().toLowerCase();
  const open = reachable(env);
  if (!raw) return { deployment: open ? "hosted" : "local" };
  if (raw === "hosted") return { deployment: "hosted" };
  if (raw === "local") {
    return {
      deployment: "local",
      ...(open && {
        warning:
          "FILMWRIGHT_DEPLOYMENT=local, but HOST or FILMWRIGHT_ALLOWED_HOSTS lets other machines in. " +
          "Anyone who can reach the studio can look for files on this computer. Set it to hosted.",
      }),
    };
  }
  return {
    deployment: "hosted",
    warning: `FILMWRIGHT_DEPLOYMENT="${raw}" is not local or hosted. Using hosted, the stricter one.`,
  };
}

export const behaviours = (deployment: Deployment) => ({
  /** Attached videos are found on this computer's disk and used where they are. */
  attachByPath: deployment === "local",
});
