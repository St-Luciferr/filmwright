/**
 * One HyperFrames version per run.
 *
 * The engine scaffolds, checks and renders with the pinned CLI, but the agent's
 * own shell calls were unpinned: a bare `npx hyperframes` installs whatever is
 * newest (0.8.183 on 21 Oct, against a 0.8.153 pin), and the hyperframes skill
 * opens every run with `npx hyperframes skills update`, which rewrites
 * ~/.claude/skills from GitHub's main branch. On the 21 Oct run that split cost
 * 25 minutes: the agent's check passed on the newer CLI, the platform's did
 * not, and the agent bumped the project with `hyperframes upgrade` chasing it.
 *
 * So every Bash command the agent runs passes through this: a call to any
 * other version of the CLI, and the two commands that change what is
 * installed, are refused with the exact command to run instead. Refused, not
 * rewritten: the person's own PreToolUse hooks (an output compactor that
 * prefixes every command) also return a rewritten input, and only one rewrite
 * survives — a refusal holds whatever else runs. The prompt names the pinned
 * form up front, so a refusal is the exception.
 */

const NPX_HYPERFRAMES =
  /\bnpx((?:\s+(?:--yes|-y))*)\s+hyperframes(?:@[^\s'"`;|&)]+)?(?=[\s'"`;|&)]|$)/g;

const MUTATING =
  /\bhyperframes(?:@[^\s'"`;|&)]+)?\s+(?:skills\s+(?:update|install|add)|upgrade|update)\b/;

export type PinOutcome = { kind: "deny"; reason: string };

/** Why this shell command may not run; null when it may. */
export function pinHyperframes(command: string, version: string): PinOutcome | null {
  const pinned = `npx --yes hyperframes@${version}`;
  if (MUTATING.test(command)) {
    return {
      kind: "deny",
      reason:
        `The HyperFrames skills and CLI are installed and pinned for this run ` +
        `(hyperframes@${version}). Updating or upgrading them mid-run puts the ` +
        "skills, your commands and the platform's check on different versions. " +
        "Skip this step and carry on with what is installed.",
    };
  }
  NPX_HYPERFRAMES.lastIndex = 0;
  const unpinned = [...command.matchAll(NPX_HYPERFRAMES)].filter((m) => !m[0].endsWith(`@${version}`));
  if (!unpinned.length) return null;
  return {
    kind: "deny",
    reason:
      `This run uses hyperframes@${version} — the version the platform checks and ` +
      `renders with. \`${unpinned[0]![0].trim()}\` would run a different one (a bare ` +
      "`npx hyperframes` installs the newest), so its results would not match the " +
      `platform's. Run the same command with \`${pinned}\` in its place.`,
  };
}
