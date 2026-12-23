# Frame packets

`build.mjs` splits `STORYBOARD.md` into one packet per frame and writes
`_role.md`, the contract every frame worker reads (ADR-0016, ADR-0019).

- `worker-role.md` is the contract. Edit it here; it changes what every frame
  looks like, so treat it as production logic.
- It carries no motion guide. Workers build the motion the storyboard states;
  giving them HyperFrames' guide as well made no visible difference (ADR-0019).

## Origin

Adapted from the `general-video` skill of
[HyperFrames](https://github.com/heygen-com/hyperframes) 0.8.153
(`frame-packets-core.mjs`, `frame-worker-core.md`, `sub-agents/frame-worker.md`),
Apache License 2.0 — see `LICENSE`. HyperFrames retired those files in October
2026 (its PR #5651).

Changed here: the two role files are one; the blueprint and motion-recipe lookup
is gone; the caption line applies only to captioned videos; statements that contradicted each other or
named files that no longer exist were removed.
