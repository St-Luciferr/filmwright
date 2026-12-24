# 0023 — One setting for local or hosted, read in one place

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Attached videos were always copied into `data/uploads`. On the person's own computer that
is a second copy of a large file for nothing. On a server a copy is the only option, and
looking for the original would search the server's disk.

## Decision

`FILMWRIGHT_DEPLOYMENT` is `local` or `hosted`. Only `deployment.ts` reads it, and turns it
into named behaviours such as `attachByPath`. Code checks the behaviour, never the setting.

Unset, it follows `HOST` and `FILMWRIGHT_ALLOWED_HOSTS`: a studio others can reach is
`hosted`. An unknown value is `hosted` too. The server enforces it; the form only follows.

A linked video keeps its location under the same kind of id an upload gets. It is checked
when chosen, on Generate, and before a run spends anything.

The browser hides where a chosen file is, so the server looks in the home folder and drives
for one with the same name, size, date and end bytes, and copies only when there is none.

## Consequences

- A linked video must stay put until its run has imported it. After that the project has its
  own version, and a later run carries on without the original.
- `hosted` adds no login and does not stop the agent reading a path typed in the prompt.
  Both have to be solved before the studio is really hosted.

## Alternatives considered

**Our own file browser.** It knows every location, but it is a second, worse file picker,
and it lists the disk over HTTP.

**A flag for attachments alone.** The next difference would have needed another flag.

**Following development or production.** `npm start` is production, and still local.
