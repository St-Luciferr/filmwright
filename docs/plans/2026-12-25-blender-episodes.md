# 3D episodes with Blender — research and plan

Status: partly built, 2026-12-26, as the `story-3d` video type ([ADR 0029](../adr/0029-3d-stories-from-a-shot-list.md)):
design points 1, 3, 4 and 6. The series folder (2) is a story world ([ADR 0030](../adr/0030-story-worlds.md)). Not built: a queue of its own (5).

Goal: a person describes a series once, then makes episodes of several minutes in which the
same characters, places and voices return, on an ordinary computer.

## What the research says

**Consistency comes from stored assets, not from prompts.** StoryBlender (arXiv 2604.03315,
April 2026) is the closest published system: agents plan a story and build it in Blender. With
its asset registry removed, characters drifted from shot to shot; the authors conclude that text
alone cannot prevent it. Its reported failures are floating objects, animations that pass through
furniture, and poor framing, all repaired by editing the scene rather than generating it again.
It is a storyboard tool and uses paid services for models, rigs and motion.

| Need | Choice | Why |
|---|---|---|
| Characters | Our own puppets, built by script | Original, no licence, and simple shapes suit the hardware |
| People, later | Quaternius or KayKit | CC0, rigged, 120+ motions (Quaternius). Neither lists a "talk" motion, so gestures are ours |
| Not used | Mixamo | Files may not be passed on, and its AI terms are unclear |
| Mouths | Rhubarb Lip Sync 1.14 | MIT, runs locally, 87 MB. Its phonetic mode covers Nepali and Hindi, less precisely |
| Voices | Kokoro and Edge, as now | One voice saved for each character |
| Renderer | EEVEE, Blender 5.3 | Already installed and measured here |

**Rendering is the limit.** A simple shot measured about 5 s a frame at 1080x1920 on this
integrated card. For rendering alone:

| Length | Frames at 12 a second | At 5 s a frame | At 10 s a frame |
|---|---|---|---|
| 30 s | 360 | 30 min | 1 h |
| 5 min | 3,600 | 5 h | 10 h |
| 22 min | 15,840 | 22 h | 44 h |

Rented graphics cards (RTX 4090) are listed at about $0.30–0.90 an hour. How much faster one
draws our scenes is unmeasured. SheepIt is free and lists EEVEE, but volunteers' computers do the
work, points are earned by rendering for others, and it promises no finish time.

**Publishing.** YouTube allows AI-made video but may refuse to pay for episodes that look
templated or mass-produced. Series need real variety, and a person approving each script.

## Design

1. **The AI writes data, not Blender code, for each episode.** As with demos (ADR 0022): a shot
   list naming the set, camera, who is present, what they do and say. One tested program turns it
   into a scene. Cheaper, repeatable, checkable, and an episode cannot invent a new face. Code is
   written only when a series gains a character, set or move, and is then reviewed and stored.
2. **A series is a folder:** `series/<id>/` holds `series.json` (style, palette, rules, voices),
   `characters/`, `sets/`, `props/` and `episodes.json` (what has happened so far). An episode
   stores the version of each it was made with, as videos do with brand kits.
3. **Shots are the unit of work.** Each has a fingerprint of its data, assets and sound. A change
   re-renders only shots whose fingerprint changed.
4. **Every frame is a file.** Stopping loses at most one frame. Identical held poses are drawn once.
   A finished shot is encoded and its frames deleted, because a 5-minute episode of frames would
   fill several gigabytes.
5. **Rendering has its own low-priority queue**, so a ten-hour episode does not block other
   videos, and it gives way while another video renders.
6. **The rest of filmwright stays.** Shots enter an ordinary project as clips, so titles,
   captions, the Music tab, exports, versions and publishing work as they do now.

## How a person uses it

1. **New series:** describe it, then approve the look of each character and set from pictures.
2. **New episode:** describe the story. Approve the script.
3. **Rough cut:** the whole episode with real voices at low quality. Fix shots here, by note.
4. **Final render:** shows the expected time, runs overnight, pauses and resumes.
5. **Afterwards:** a note on one shot remakes that shot.

## Phases

Each phase ends in something to watch, and a decision whether to go on.

| Phase | Builds | Go on if |
|---|---|---|
| 0. Pilot | 30 s, one original character, one set, three shots, voice and mouth | The look is liked, and a frame takes under 10 s |
| 1. Shot renderer | Shot list format, checks, resumable frames, fingerprints, rough mode | The pilot can be rebuilt from data alone, and survives being stopped |
| 2. Series | Saved characters, sets and voices, approval pictures, series pages | Two episodes made apart show the same character |
| 3. Episodes | Script, rough cut, notes on a shot, final render, in the studio | A 2-minute episode with two characters, its AI cost recorded |
| 4. Longer and faster | Rented card, more moves, people from CC0 packs, 5 minutes and more | Decided from phase 3's numbers |

Phase 0 is made outside the product, without a paid run. Phase 3 is the first that needs one.

## Risks

| Risk | Answer |
|---|---|
| It looks stiff | Stylised puppets at 12 frames a second, few moves done well. Phase 0 tests this first |
| Characters pass through things | Sets carry marked places to stand and sit; checks before rendering |
| Bad framing | A short list of tested camera set-ups that aim at the characters |
| Too slow here | Rough cuts first, held poses drawn once, then a rented card |
| Disk (17 GB free here) | Encode and clear each shot; refuse to start without room |
| Blender updates break scripts | The version is pinned, and a small scene is rendered as a test |

## Not planned

Realistic people, detailed acting, cloth, crowds and fluids.

## Sources

- StoryBlender: https://arxiv.org/html/2604.03315v1
- Quaternius: https://quaternius.com/packs/universalanimationlibrary.html
- KayKit: https://kaylousberg.itch.io/kaykit-character-animations
- Rhubarb Lip Sync: https://github.com/DanielSWolf/rhubarb-lip-sync
- Mixamo, users quoting Adobe's FAQ: https://community.adobe.com/questions-696/mixamo-faq-licensing-royalties-ownership-eula-and-tos-589400
- SheepIt: https://www.sheepit-renderfarm.com/faq
- Card prices, December 2026: https://getdeploying.com/reference/cloud-gpu/nvidia-rtx4090
- YouTube policy: https://support.google.com/youtube/answer/1311392
