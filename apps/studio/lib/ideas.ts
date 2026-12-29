import type { Workflow } from "@filmwright/engine/types";

/** Starting points: a whole prompt each, to be changed rather than admired. */
export const IDEAS: { label: string; workflow: Workflow; prompt: string }[] = [
  {
    label: "Launch a product",
    workflow: "product-launch-video",
    prompt:
      "A promo for [your product], which helps [who] to [do what]. One idea: [the moment it makes easier]. Open on the problem, show the product solving it, and end on the name and [what to do next]. Confident and warm. It must make sense with the sound off.",
  },
  {
    label: "Explain a topic",
    workflow: "faceless-explainer",
    prompt:
      "Explain [topic] to someone who has never heard of it. Start with a question they have wondered about, use one everyday comparison all the way through, and end on the one thing to remember. Friendly and clear, no jargon.",
  },
  {
    label: "Quiz question",
    workflow: "quiz",
    prompt:
      "A quiz question about [subject]: “[your question]” Options: [A], [B], [C], [D]. The answer is [B] because [why]. Give three seconds to think with a countdown, then reveal it and explain it in one sentence.",
  },
  {
    label: "Tips list",
    workflow: "tips-list",
    prompt:
      "Five tips for [goal], one short line each, counted on screen, with the best one last: [tip 1], [tip 2], [tip 3], [tip 4], [tip 5]. Quick and useful, no filler. End by asking which one they will try.",
  },
  {
    label: "Edit my clips",
    workflow: "footage-edit",
    prompt:
      "Cut the videos I attached into one short [recap / highlight reel] of [what happened]. Open on the best moment, keep the energy up, and add a short title at the start. Finish on [the last shot you want].",
  },
  {
    label: "Tell a story",
    workflow: "character-story",
    prompt:
      "A drawn character, [who they are], wants [what] but [what gets in the way]. Something small changes their mind, and they [how it ends]. Original character design, expressive face, simple shapes, warm colours. Tell it with actions, with almost no text.",
  },
  {
    label: "Tell a 3D story",
    workflow: "story-3d",
    prompt:
      "[Who, a person or a talking animal] in [where: a harbour, a forest, a small village] wants [what], but [what gets in the way]. They talk it over with [who else]. It ends with [how it ends]. Warm and funny, for [children or families], with a clear beginning, middle and end.",
  },
  {
    label: "Start an anime",
    workflow: "anime-story",
    prompt:
      "Episode 1 of an original anime about [who: age, what they do], who lives in [where] and [what they want, or are hiding]. In this episode, [what happens that changes everything]. [Who else] is there too, and does not agree. Quiet at first, then tense; it ends on a question that the next episode answers.",
  },
  {
    label: "Film something in 3D",
    workflow: "film-3d",
    prompt:
      "A 3D film of [a thing, a machine, a place], shown as nobody can see it in real life: [from inside, taken apart in the air, a thousand times larger]. It should look filmed, not animated: real materials, dramatic light, slow camera. A calm voice explains [the one thing to understand]. It ends on [the last picture].",
  },
];

const BLANK = /\[[^\][\n]{1,60}\]/g;
const BLANKS = new Set(IDEAS.flatMap((i) => i.prompt.match(BLANK) ?? []));

/**
 * The first blank of an example still to be filled in, such as "[your product]".
 * Only the examples' own: brackets someone typed themselves mean what they mean.
 */
export const blank = (prompt: string): string | null =>
  prompt.match(BLANK)?.find((b) => BLANKS.has(b)) ?? null;
