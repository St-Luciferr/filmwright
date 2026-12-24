# Security

Read this before exposing the studio to anything but localhost.

## The core fact

The authoring session runs with `permissionMode: "bypassPermissions"`
([ADR-0005](../adr/0005-bypass-permissions.md)). **The agent can run arbitrary
commands as the user who started the worker** — the same authority Claude Code
itself has on that machine.

Authoring a video is hundreds of file writes and shell invocations. There is no
interactive approver in a headless worker, and an allowlist tight enough to
matter would break generation.

## What that means in practice

> **A prompt submitted to this platform is equivalent to a prompt typed into your
> own terminal.**

The studio has **no authentication**. Anyone who can reach the port can queue a
job, and therefore can run commands as you.

- It binds to `127.0.0.1` by default. `HOST=0.0.0.0` overrides that; do not,
  unless you have read this whole page and meant it.
- Do not put it on a shared network or behind a tunnel.
- Treat the prompt box as a shell prompt.

## Attached videos

Uploaded videos are copied to `data/uploads/`, which is not in git, and are never served
back. Videos used where they are are not copied; only their location is stored there.

To find one, the studio searches the home folder and connected drives for a file matching
the one you chose, and returns its location. On a server that would be the server's disk, so
`FILMWRIGHT_DEPLOYMENT=hosted` makes the server refuse it. Unset, a studio opened with `HOST`
or `FILMWRIGHT_ALLOWED_HOSTS` is `hosted`. Behind a reverse proxy or tunnel on the same
machine it cannot tell, so **set `hosted` yourself there**. The setting covers only this: it
adds no login, and a path typed in the prompt is still read.

The name you gave is cleaned before the agent sees it. The frames the agent
looks at while editing go to the model, like everything else it reads.

## What bounds a run

| Bound | Mechanism |
|---|---|
| Working directory | `cwd` is the single project directory; no `additionalDirectories` |
| Spend | `FILMWRIGHT_MAX_BUDGET_USD`, enforced by the SDK |
| Wall clock | `FILMWRIGHT_TIMEOUT_MINUTES`, aborts the session |
| Interruption | Cancel aborts promptly; parking frees the worker |

These bound *scope and cost*. They are not a sandbox. `cwd` constrains where the
agent is pointed, not what a shell command can reach.

## What is actually enforced

**Paths.** The file-serving routes are confined and verified:

| Route | Confined to | Verified |
|---|---|---|
| `artifact` | the job's project directory | traversal → `403`, symlink out → `403` |
| `storyboard/image` | the project's `storyboard/` | traversal → `403`, `renders/` → `403`, symlink out → `403` |
| `video` | the project directory | resolved, links followed, checked |
| `captions` (write) | the job's project directory | outside `projects/` → `409` |
| `render` (spawn) | the job's project directory | outside `projects/` → `409` |

All of them go through `confinedPath` / `projectPath`, which resolve symlinks
before comparing against the permitted prefix — the agent writes freely inside
its project, so a link pointing outward is an ordinary thing for it to leave
behind. `confinedPath` additionally refuses anything that is not a regular file.

Two limits worth knowing: a **hardlink** defeats any realpath-based scheme (the
link *is* the file, with no path to resolve), and the check is not atomic with
the open that follows it, so a path component swapped in that window wins. Both
need local write access inside the project directory — which the agent has.

The worker's **own** use of `projectDir` (as a render cwd in `pipeline.ts`) does
not re-check through `projectPath`: it renders a directory it created itself and
never took from a request. The HTTP routes that read, write, serve, spawn or
delete under a project all do go through `projectPath`/`confinedPath`.

**Re-verify these whenever a file-serving route changes** — see
[testing](../developer-guide/07-testing.md#http-checks). `noUnusedLocals` is on
in both tsconfigs specifically because a confinement helper that was imported
and never called once shipped this way, and typecheck said nothing.

**Cross-site requests.** `proxy.ts` guards `/api/*` in two layers:

1. **Host.** Every API request must be addressed to `localhost`, `127.0.0.1`,
   `[::1]`, or a name listed in `FILMWRIGHT_ALLOWED_HOSTS` (or `HOST`, when it
   is a specific interface). This is the layer that matters: `Origin`-versus-
   `Host` alone is defeated by **DNS rebinding**, where a page served from
   `attacker.example` re-resolves that name to `127.0.0.1` and every subsequent
   request is *genuinely* same-origin, with every header telling the truth.
   Pinning the names this server answers to is what breaks that.
2. **Origin.** Mutating methods are refused when the browser reports the request
   as cross-site, or when `Origin` does not match the host.

Requests with no browser headers at all (curl, the `requeue` CLI, your own
scripts) pass the second layer, because that is not what a hostile page can
send. They still have to satisfy the first.

This is not authentication. It stops another *site* acting as you; it does
nothing about another *person* who can reach the port.

**The hand editor's own server.** **Open the editor** starts HyperFrames' Studio
on `127.0.0.1`, on a port from 3320 up, and `scripts/editor-proxy.mjs` in front of
it on the next free port. The editor page frames the proxy. The proxy refuses any
request not addressed to localhost (`403`), which blocks DNS rebinding, and its
`frame-ancestors` lets only the studio frame it. The Studio's own port is not
covered. It refuses cross-site writes that lack its precondition header (`428`)
but answers any `Host`, so while it is open a DNS-rebinding page aimed at that port
could read and write that one project's files. It runs only while someone is
editing: **Done editing** stops it, and every run stops it before starting. The
studio starts it with telemetry off.

Request validation is centralised in `parseSpec`; note that it validates
*shape*, not intent. There is no prompt filtering, by design — that would be
theatre given the bypassed permissions.

**Demo recordings.** `scripts/demo.mjs` drives a browser on a site the person names,
possibly signed in as them. Three things bound it: top-level pages outside that host are
refused, controls whose label says buy, pay, delete, subscribe or sign out are never
pressed, and passwords are never typed. These stop mistakes. They are not a boundary: the
agent runs commands as you, and could drive a browser some other way. A page being filmed
can also try to instruct the agent; the prompt says to treat it as content only. **Use a
demo account.** Sign-ins are kept in `data/sessions/`, readable by you alone and ignored by
git. Delete the file to forget one.

## Credentials

The Agent SDK reuses `~/.claude/.credentials.json` when `ANTHROPIC_API_KEY` is
unset. Nothing is copied into the repository, and generated projects contain no
credentials.

The **authoring session** inherits `process.env` — anything in your environment,
and now anything in `.env`, is visible to the agent. That is inherent: it is a
Claude Code session with your authority.

Every **other** child gets a scrubbed copy (`childEnv`): the renderer's `npx`,
which fetches and executes a package from the registry, and the media probe the
health page shells out to. Names containing `KEY`, `TOKEN`, `SECRET`,
`CREDENTIAL`, `PASSWORD`, `PASSWD`, `PASSPHRASE`, `BEARER`, `AUTH`, `COOKIE` are
dropped, as are `PAT`/`*_PAT`, `SERVICE_ACCOUNT`, `PGPASSWORD`, `MYSQL_PWD`,
`NETRC`, `KUBECONFIG`, `GNUPGHOME`, `XAUTHORITY`, `*_PWD`, `*_DSN`, `*_WEBHOOK`
and any value that is a URL with credentials embedded in it. `SSH_AUTH_SOCK` is
dropped deliberately — nothing spawned here needs the agent socket. PATH, HOME
and the toolchain's configuration survive.

**Notifications.** Nothing leaves the machine unless `FILMWRIGHT_NOTIFY_URL` is set.
Then the project's name and one line of detail go to that address. A public ntfy topic
has no password, so its name is the secret.

**This reduces accidental exposure; it is not a boundary.** It is a name
denylist, so an unconventionally-named credential slips through, and the child
keeps `HOME` regardless — a hostile package it installs can still read
`~/.npmrc`, `~/.aws/credentials` or `~/.claude/.credentials.json` for itself.
Treat it as hygiene, not containment.

## If you need multi-user

This design is single-operator. Making it safe for anyone else means, at minimum:

1. Running the worker in a container with no host mount beyond the project
   directory.
2. Authentication on the studio.
3. Per-user job isolation — the store assumes one trusted operator.

None of that exists today. Do not skip it and hope.
