"""English Kokoro lines, with a say in how they are read (ADR-0034).

Kokoro plans a line (how long each sound lasts, its pitch and its loudness) and
then makes the sound from that plan. The published model runs both in one go, so
the only control is speed. Here it is cut in two between the plan and the sound,
and the plan is changed on the way: a wider melody, a stressed word, a pause, or
sentences that last as long as the ones they replace.

With nothing changed the audio is the same, sample for sample.

Reads {"model", "voices", "cache", "lines": [...]} on stdin. A line has "text",
"voice", "out", "speed" and "lively"; to stand in for another recording it also
has "seconds", "like" (the old file) and "sentences" ([start, end] of each).
Prints one JSON object for each line. Exits with 3 when it cannot run here.
"""

import json
import os
import re
import sys
from operator import itemgetter

try:
    import numpy as np
    import onnxruntime as ort
    import soundfile as sf
    from kokoro_onnx.config import SAMPLE_RATE as RATE
    from kokoro_onnx.tokenizer import Tokenizer
    from kokoro_onnx.trim import trim
except ImportError as err:
    print(f"not installed: {err.name}", file=sys.stderr)
    sys.exit(3)

FRAME = 600  # samples in one unit of duration
MOST = 400  # sounds in one go; the model takes 510 and reads a little flat near that
WIDER = 1.3
# Voices that are slower than the rest at speed 1, brought to the same pace.
PACE = {"am_michael": 1.1, "bm_george": 1.05, "bm_lewis": 1.04, "af_kore": 1.04}
STRESS = re.compile(r"(?<![\w*])\*(\S(?:[^*\n]*\S)?)\*(?![\w*])")
PAUSE = re.compile(r"(?<!\w)\[(\d(?:\.\d+)?)\]")
VOWELS = set("aeiouæɑɐɔəɚɛɜɪʊʌᵻAIOWYi")
ENDS = re.compile(r"(?<=[.?!…])\s+|(?<=[.?!…][\"'”’)])\s+")


def split_model(model, cache):
    """The two halves of the model, cut once and kept."""
    halves = [os.path.join(cache, f"kokoro-{half}-2.onnx") for half in ("plan", "sound")]
    if all(map(os.path.exists, halves)):
        return halves
    try:
        import onnx
        from onnx import TensorProto, helper
        from onnx.utils import Extractor
    except ImportError as err:
        print(f"not installed: {err.name}", file=sys.stderr)
        sys.exit(3)
    whole = onnx.load(model)
    graph = whole.graph
    rounding = next((n for n in graph.node if n.name == "/encoder/Round"), None)
    middle = ["/encoder/MatMul_1_output_0", "/encoder/Reshape_output_0", "/encoder/Reshape_1_output_0"]
    lasts = "/encoder/Clip_output_0"
    made = {o for n in graph.node for o in n.output}
    if rounding is None or not {*middle, lasts} <= made:
        print("this Kokoro model is built differently", file=sys.stderr)
        sys.exit(3)
    asked = rounding.input[0]
    graph.node.insert(list(graph.node).index(rounding), helper.make_node("Mul", [rounding.input[0], "stretch"], ["stretched"]))
    rounding.input[0] = "stretched"
    graph.input.append(helper.make_tensor_value_info("stretch", TensorProto.FLOAT, [1, "sequence_length"]))
    for name in [*middle, lasts, asked]:
        graph.value_info.append(helper.make_tensor_value_info(name, TensorProto.FLOAT, None))
    cutter = Extractor(whole)
    os.makedirs(cache, exist_ok=True)
    for half, takes, gives in (
        (halves[0], ["tokens", "style", "speed", "stretch"], [*middle, lasts, asked]),
        (halves[1], [*middle, "style"], ["audio"]),
    ):
        part = f"{half}.{os.getpid()}"
        onnx.save(cutter.extract_model(takes, gives), part)
        os.replace(part, half)
    return halves


class Reader:
    def __init__(self, model, voices, cache):
        self.voices = np.load(voices)
        self.words = Tokenizer()
        self.plan, self.sound = (
            ort.InferenceSession(p, providers=["CPUExecutionProvider"]) for p in split_model(model, cache)
        )

    def sounds(self, text, lang):
        return self.words.known(self.words.phonemize(text, lang).strip())

    def sentences(self, text, lang):
        """Each sentence as its sounds, the words stressed in it and its pauses."""
        found = []
        text = re.sub(r"(?<=[.?!…])\s*(?=\[\d)", " ", text)
        for sentence in filter(None, (s.strip() for s in ENDS.split(text))):
            said, stressed, pauses = "", [], []
            for bit in re.split(r"(\[\d(?:\.\d+)?\])", sentence):
                if PAUSE.fullmatch(bit):
                    if said or not found:
                        pauses.append((len(said), min(2.0, float(bit[1:-1]))))
                    else:  # it came after the full stop, so it belongs to the sentence before
                        found[-1][2].append((len(found[-1][0]), min(2.0, float(bit[1:-1]))))
                    continue
                at = 0
                for m in [*STRESS.finditer(bit), None]:
                    for piece, strong in ((bit[at : m.start() if m else None], False), (m[1] if m else "", True)):
                        sounds = self.sounds(piece, lang) if piece.strip() else ""
                        if not sounds:
                            continue
                        if said and not re.match(r"[.,?!;:…”)]", sounds):
                            said += " "
                        if strong:
                            stressed.append((len(said), len(said) + len(sounds)))
                        said += sounds
                    at = m.end() if m else at
            if said:
                found.extend([part, [], []] for part in self.fitting(said)) if len(said) > MOST else found.append([said, stressed, pauses])
        return found

    @staticmethod
    def fitting(said):
        """A sentence too long to read in one go, cut at commas, then at words."""
        parts, now = [], ""
        for word in re.split(r"(?<=[,;:]) |(?<= )", said):
            for piece in re.findall(rf".{{1,{MOST}}}", word):
                if len(now) + len(piece) > MOST:
                    parts.append(now.strip())
                    now = ""
                now += piece if piece.endswith(" ") else piece + " "
        return [p for p in [*parts, now.strip()] if p]

    def groups(self, sentences):
        """The sentences that are read in one go, by number."""
        out, size = [[]], 0
        for i, (said, _, _) in enumerate(sentences):
            if out[-1] and size + len(said) > MOST:
                out.append([])
                size = 0
            out[-1].append(i)
            size += len(said) + 1
        return out

    def planned(self, group, voice, speed, wanted=None):
        """How one go would be read, before any sound is made.

        `wanted` is how long each sentence should take, in the model's own steps of
        25 ms. The model rounds every sound to whole steps, so asking it for a tenth
        less changes nothing for the many sounds that take one or two. The steps are
        given out here instead, and the total comes out exact.
        """
        said = " ".join(s for s, _, _ in group)
        ids = np.array([[0, *self.words.tokenize(said), 0]], np.int64)
        n = ids.shape[1] - 2
        style = self.voices[voice][min(n, 510) - 1].reshape(1, -1).astype(np.float32)
        takes = {"tokens": ids, "style": style, "speed": np.array([speed], np.float32), "stretch": np.ones((1, n + 2), np.float32)}
        starts, stresses, at = [], [], 0
        for here, stressed, _ in group:
            starts.append(at)
            for x, y in stressed:
                vowel = here.find("ˈ", x, y) + 1 or x
                while vowel < y - 1 and here[vowel] not in VOWELS:
                    vowel += 1
                stresses.append((at + x, at + y, at + vowel))
            at += len(here) + 1
        longer = takes["stretch"][0]
        for x, y, vowel in stresses:
            longer[1 + x : 1 + y] *= 1.08
            longer[1 + vowel] *= 1.25
        out = self.plan.run(None, takes)
        if wanted:
            steps, asked = out[3].ravel().copy(), out[4].ravel()
            for (here, _, _), a, want in zip(group, starts, wanted):
                spoken = slice(1 + a, 1 + a + spoken_part(here))
                steps[spoken] = shared(steps[spoken], want)
            takes["stretch"] = (steps / np.maximum(asked, 1e-6)).reshape(1, -1).astype(np.float32) * longer
            out = self.plan.run(None, takes)
        text, pitch, energy, lasts, _ = out
        return text, pitch, energy, np.concatenate([[0], np.cumsum(lasts.ravel())]), style, starts, stresses

    def lengths(self, sentences, voice, speed):
        """Steps each sentence takes to say, without the silence around it."""
        out = []
        for g in self.groups(sentences):
            edge, starts = itemgetter(3, 5)(self.planned([sentences[i] for i in g], voice, speed))
            out += [int(edge[1 + at + spoken_part(sentences[i][0])] - edge[1 + at]) for i, at in zip(g, starts)]
        return out

    def read(self, group, voice, speed, lively, wanted=None):
        """One go of the model: the audio, and where each of its sounds begins."""
        text, pitch, energy, edge, style, starts, stresses = self.planned(group, voice, speed, wanted)
        if lively or stresses:
            pitch, energy = self.livelier(pitch, energy, edge, WIDER if lively else 1.0, stresses)
        audio = self.sound.run(None, dict(zip((i.name for i in self.sound.get_inputs()), (text, pitch, energy, style))))[0].ravel()
        return audio, (edge * FRAME).astype(int), starts

    @staticmethod
    def livelier(pitch, energy, edge, wider, stresses):
        hz, loud = pitch.ravel().copy(), energy.ravel().copy()
        voiced = hz > 60
        if not voiced.any():
            return pitch, energy
        note = 12 * np.log2(np.maximum(hz, 1))
        middle = np.median(note[voiced])
        note = middle + (note - middle) * wider
        when = np.arange(len(hz)) / 2
        for x, y, vowel in stresses:
            centre = (edge[1 + vowel] + edge[2 + vowel]) / 2
            bump = np.exp(-0.5 * ((when - centre) / max(3.0, (edge[1 + y] - edge[1 + x]) / 3)) ** 2)
            note, loud = note + 1.5 * bump, loud + 0.25 * bump
        off = note - middle
        note = middle + np.maximum(np.where(off > 9, 9 + (off - 9) * 0.3, off), -10)
        hz[voiced] = 2 ** (note[voiced] / 12)
        return hz.reshape(pitch.shape).astype(np.float32), loud.reshape(energy.shape).astype(np.float32)

    def line(self, sentences, voice, speed, lively):
        """The whole line, as the model reads it, with the pauses put in."""
        out = []
        for g in self.groups(sentences):
            group = [sentences[i] for i in g]
            audio, edge, starts = self.read(group, voice, speed, lively)
            stops = [(at + p, sec) for (_, _, pauses), at in zip(group, starts) for p, sec in pauses]
            tail = sum(sec for p, sec in stops if p + 2 >= len(edge) - 2)
            for p, sec in sorted(stops, reverse=True):
                if p + 2 < len(edge) - 2:
                    audio = parted(audio, quietest(audio, edge[p], edge[p + 2]), sec)
            out += [silence(0.25)] * bool(out) + [trim(audio)[0], silence(tail)]
        return np.concatenate(out)

    def pieces(self, sentences, voice, speed, lively, wanted):
        """Every sentence as its own audio, silence cut from both ends."""
        out = []
        for g in self.groups(sentences):
            group = [sentences[i] for i in g]
            audio, edge, starts = self.read(group, voice, speed, lively, [wanted[i] for i in g])
            cuts = [0]
            for (said, _, _), at in zip(group[:-1], starts):  # between the full stop and the next word
                cuts.append(quietest(audio, edge[at + len(said)], edge[min(at + len(said) + 2, len(edge) - 1)]))
            for a, b in zip(cuts, [*cuts[1:], len(audio)]):
                out.append(fade(fade(trim(audio[a:b])[0], out=True)))
        return out


def spoken_part(said):
    """How many of a sentence's sounds come before the full stop."""
    return len(re.sub(r"[\s.,?!;:…”\")]+$", "", said))


def shared(steps, total):
    """`total` whole steps given out in proportion, with at least one for every sound."""
    total = max(len(steps), round(total))
    spare = np.maximum(steps - 1, 0)
    if not spare.sum():
        spare = np.ones(len(steps))
    ends = np.round(np.cumsum(spare) * (total - len(steps)) / spare.sum())
    return 1 + np.diff(ends, prepend=0)


def quietest(audio, a, b, frame=240):
    a, b = max(0, min(a, len(audio) - frame)), min(b, len(audio) - frame)
    return min(range(a, max(a, b) + 1, frame), key=lambda i: float((audio[i : i + frame] ** 2).sum())) + frame // 2


def parted(audio, at, seconds):
    return np.concatenate([fade(audio[:at], out=True), silence(seconds), fade(audio[at:])])


def silence(seconds):
    return np.zeros(max(0, round(seconds * RATE)), np.float32)


def fade(audio, out=False, over=120):
    audio = audio.copy()
    n = min(over, len(audio))
    if n:
        ramp = np.linspace(0, 1, n, dtype=np.float32)
        audio[-n if out else 0 : None if out else n] *= ramp[::-1] if out else ramp
    return audio


def loudness(audio):
    """How loud the speech is, leaving out the gaps."""
    usable = len(audio) // 480 * 480
    if not usable:
        return 0.0
    level = np.sqrt((audio[:usable].reshape(-1, 480) ** 2).mean(1))
    return float(np.sqrt((level[level > level.max() * 0.05] ** 2).mean())) if level.max() > 0 else 0.0


def in_place(reader, sentences, line, speed):
    """The line said again so that each sentence starts and ends where the old one did."""
    slots, seconds = line.get("sentences"), line["seconds"]
    voice, lively = line["voice"], line["lively"]
    own = [n * FRAME / RATE for n in reader.lengths(sentences, voice, speed)]
    if not slots or len(slots) != len(sentences):
        first, last = (slots[0][0], slots[-1][1]) if slots else (0.0, seconds)
        gap = 0.3 if len(own) > 1 else 0.0
        rate = max(0.1, last - first - gap * (len(own) - 1)) / sum(own)
        slots, at = [], first
        for long in own:
            slots.append((at, at + long * rate))
            at += long * rate + gap
    for least in (0.8, 0.7, 0.6, 0.5):  # as slow as it was, but no faster than it has to be
        wanted = [long * min(1.25, max(least, (b - a) / long)) for (a, b), long in zip(slots, own)]
        end = 0.0
        for i, ((start, _), long) in enumerate(zip(slots, wanted)):
            end = max(start, end + (0.12 if i else 0.0)) + long
        if end <= seconds + 0.05:
            break
    audio = silence(0)
    steps = [w * RATE / FRAME for w in wanted]
    for i, ((start, _), part) in enumerate(zip(slots, reader.pieces(sentences, voice, speed, lively, steps))):
        audio = np.concatenate([audio, silence(max(start - len(audio) / RATE, 0.12 if i else 0.0)), part])
    size = round(seconds * RATE)
    if len(audio) > size:
        audio = fade(audio[:size], out=True)
    return np.concatenate([audio, np.zeros(size - len(audio), np.float32)])


def main():
    ask = json.load(sys.stdin)
    if not (os.path.exists(ask["model"]) and os.path.exists(ask["voices"])):
        print("the voice model is not downloaded yet", file=sys.stderr)
        sys.exit(3)
    reader = Reader(ask["model"], ask["voices"], ask["cache"])
    for line in ask["lines"]:
        voice = line["voice"]
        speed = min(2.0, max(0.5, float(line.get("speed", 1)) * (PACE.get(voice, 1.0) if line["lively"] else 1.0)))
        sentences = reader.sentences(line["text"], "en-gb" if voice[0] == "b" else "en-us")
        if not sentences:
            raise SystemExit(f"nothing to say in {line['text']!r}")
        if line.get("seconds"):
            audio = in_place(reader, sentences, line, speed)
        else:
            audio = reader.line(sentences, voice, speed, line["lively"])
        if line.get("like"):
            old, _ = sf.read(line["like"], dtype="float32", always_2d=True)
            was, now = loudness(old.mean(1)), loudness(audio)
            audio = audio * (was / now if was and now else 1.0)
        audio = audio * min(1.0, 0.98 / max(1e-6, float(np.abs(audio).max())))
        sf.write(line["out"], audio, RATE)
        print(json.dumps({"out": line["out"], "seconds": round(len(audio) / RATE, 3)}), flush=True)


if __name__ == "__main__":
    main()
