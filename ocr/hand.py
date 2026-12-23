"""
The writing: what every line says, among the names and the notations it can have.

The recogniser gives, for every step along a line, how likely each letter is. Its last layer
(hand.npz) was adapted to the handwriting of the trainers on lines transcribed by hand. Instead of
taking the likeliest letters and then looking for a similar name, every name is weighed on all the
likelihoods: a sum along the line, no language model.
"""
import numpy as np
import onnxruntime

onnxruntime.disable_telemetry_events()

SYMBOLS = ["", *"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", *" -.,/+°\"'%*(){"]  # the first is "nothing here"; "{" is any brace
INDEX = {s: i for i, s in enumerate(SYMBOLS)}
NEVER = -1e9


class Reader:
    def __init__(self, body, hand):
        self.body = onnxruntime.InferenceSession(body)
        data = np.load(hand)
        order = np.argsort(data["group"], kind="stable")
        group = data["group"][order]
        self.starts = np.flatnonzero(np.r_[True, np.diff(group) != 0])
        self.present = group[self.starts]
        self.weights, self.bias = data["weights"][:, order], data["bias"][order]
        self.scale, self.hand, self.offset = data["scale"], data["hand"], data["offset"]

    def features(self, strips):
        """What the network sees at every step along each strip."""
        out = [None] * len(strips)
        wide = [int(np.ceil(48 * s.shape[1] / s.shape[0])) for s in strips]
        order = sorted(range(len(strips)), key=lambda i: wide[i])
        for at in range(0, len(order), 6):
            part = order[at:at + 6]
            width = max(320, max(wide[i] for i in part))
            batch = np.zeros((len(part), 3, 48, width), np.float32)
            for k, i in enumerate(part):
                batch[k, :, :, :wide[i]] = _resize(strips[i], wide[i])
            features = self.body.run(None, {"x": batch})[0]
            for k, i in enumerate(part):
                out[i] = features[k, :max(1, round(features.shape[1] * wide[i] / width))]
        return out

    def read(self, strips):
        """log-probability of every symbol at every step of each strip."""
        out = []
        for f in self.features(strips) if strips else []:
            z = f @ self.weights + self.bias
            p = np.exp(z - z.max(1, keepdims=True))
            known = np.full((len(f), len(SYMBOLS)), 1e-7, np.float32)
            known[:, self.present] += np.add.reduceat(p / p.sum(1, keepdims=True), self.starts, axis=1)
            z = self.scale * np.log(known) + f @ self.hand + self.offset
            z -= z.max(1, keepdims=True)
            out.append((z - np.log(np.exp(z).sum(1, keepdims=True))).astype(np.float32))
        return out


def _resize(strip, width):
    import cv2
    return (cv2.resize(strip, (width, 48)).astype(np.float32).transpose(2, 0, 1) / 255 - 0.5) / 0.5


def free(steps):
    """The likeliest letters, with a space where there is a gap."""
    best = steps.argmax(1)
    marks = [(t, k) for t, k in enumerate(best) if k and (t == 0 or best[t - 1] != k)]
    if not marks:
        return ""
    gaps = np.diff([t for t, _ in marks])
    usual = max(2.0, float(np.median(gaps)) if len(gaps) else 2.0)
    text = SYMBOLS[marks[0][1]]
    for gap, (_, k) in zip(gaps, marks[1:]):
        text += (" " if gap > 2.2 * usual else "") + SYMBOLS[k]
    return " ".join(text.split())


# --- Weighing the names and the notations -----------------------------------------------------

# Costs, in the same unit as the likelihoods (natural logarithms), for what the vocabulary does not explain.
FLOOR = -7.0        # one step can never count more than this
HEAD, GAP, TAIL = 1.6, 1.8, 1.3  # a step with writing before the name, between name and sets, after the sets
NO_SETS = 9.0       # a line without sets
ALIKE = 1.2         # a digit written like a letter, or the other way round; a small letter if less alike
# In a name an "8" is a "B", in the repetitions an "S" is a "5" and sometimes an "8".
DIGITS = {"5": "S", "0": "OQD", "1": "ILJ", "2": "Z", "8": "Bs", "6": "G", "4": "AGY9", "7": "T", "9": "G4", "S": "5", "O": "0", "I": "1"}
LETTERS = {"S": "5", "O": "0", "I": "1L", "L": "1I", "Z": "2", "B": "8", "G": "6", "A": "4", "D": "O0", "T": "7"}

NUMBERS = [str(n) for n in [*range(1, 31), *range(35, 155, 5), *range(160, 310, 10)]] + [f"{n},5" for n in range(2, 80, 5)] + ["1,25", "3,75", "6,25", "8,75", "11,25", "13,75", "16,25", "18,75"]
WORDS = ["KG", "XP", "X", "P", "XLATO", "XBRACCIO", "L", "X3ALT", "X2ALT", "X4ALT", "X2/3ALT", "X3", "X2", "X4", "SCALAPESO", "STESSOCARICO", "CORDA", "PESO", "*", '"', "("]
# Seconds every repetition is held. So many signs hardly ever come together by chance: they cost less than a word.
HOLDS = [(f'ISO{n}"', 0.5 if n == 2 else 1.0) for n in range(1, 6)]


class Lexicon:
    """Every entry as a chain of symbols, one after the other in long arrays."""

    def __init__(self, entries, backwards=False):
        symbol, first = [], []
        for shape, _ in entries:
            for k, char in enumerate(reversed(shape) if backwards else shape):
                symbol.append(INDEX[char])
                first.append(k == 0)
        self.entries = entries
        self.symbol = np.array(symbol)
        self.first = np.flatnonzero(first)
        self.last = np.r_[self.first[1:] - 1, len(symbol) - 1]
        # The same letter twice needs something between the two.
        self.double = np.r_[False, self.symbol[1:] == self.symbol[:-1]] & ~np.array(first)
        self.cost = np.array([cost for _, cost in entries], np.float32)


def sweep(steps, lexicon, before):
    """
    Score of every entry ended before every step: [step][entry].
    before[t]: score of the best explanation of what comes before step t.
    """
    n = len(lexicon.symbol)
    on, gap, enter = np.full(n, NEVER, np.float32), np.full(n, NEVER, np.float32), np.empty(n, np.float32)
    out = np.full((len(steps) + 1, len(lexicon.entries)), NEVER, np.float32)
    likely = steps[:, lexicon.symbol]
    for t in range(len(steps)):
        enter[1:] = on[:-1]
        enter[lexicon.double] = NEVER
        np.maximum(enter[1:], gap[:-1], out=enter[1:])
        enter[lexicon.first] = before[t] - lexicon.cost
        np.maximum(gap, on, out=gap)
        gap += steps[t, 0]
        np.maximum(on, enter, out=on)
        on += likely[t]
        out[t + 1] = np.maximum(on[lexicon.last], gap[lexicon.last])
    return out


def repeated(steps, lexicon, other):
    """best[t]: the first t steps as any number of entries; other[t]: total cost of leaving them unexplained."""
    n = len(lexicon.symbol)
    on, gap, enter = np.full(n, NEVER, np.float32), np.full(n, NEVER, np.float32), np.empty(n, np.float32)
    best, likely, skip = np.zeros(len(steps) + 1, np.float32), steps[:, lexicon.symbol], np.diff(other)
    for t in range(len(steps)):
        enter[1:] = on[:-1]
        enter[lexicon.double] = NEVER
        np.maximum(enter[1:], gap[:-1], out=enter[1:])
        enter[lexicon.first] = best[t] - lexicon.cost
        np.maximum(gap, on, out=gap)
        gap += steps[t, 0]
        np.maximum(on, enter, out=on)
        on += likely[t]
        best[t + 1] = max(best[t] + skip[t], on[lexicon.last].max(), gap[lexicon.last].max())
    return best


def alike(steps, table):
    out = steps.copy()
    for symbol, others in table.items():
        for other in others:
            out[:, INDEX[symbol]] = np.maximum(out[:, INDEX[symbol]], steps[:, INDEX[other.upper()]] - ALIKE * (2 if other.islower() else 1))
    return out


def contexts(steps):
    """The same steps seen as part of a name and as part of the numbers, and the cost of nothing."""
    steps = np.maximum(steps, FLOOR)
    at = lambda *chars: np.max([steps[:, INDEX[c]] for c in chars], axis=0)
    # Full stops and spaces come and go: "P. INCL M.P." is PINCLMP.
    nothing = np.maximum(steps[:, 0], at(" ", ".", "°", '"', "'") - 0.3)
    name, numbers = alike(steps, LETTERS), alike(steps, DIGITS)
    name[:, 0] = np.maximum(nothing, at("-") - 0.5)
    # Here quotes mean seconds.
    numbers[:, 0] = np.maximum(steps[:, 0], np.maximum(at(" ", ".", "°", "'") - 0.3, at('"') - 1.2))
    numbers[:, INDEX["-"]] = np.maximum(numbers[:, INDEX["-"]], at(".", "/") - 0.7)
    numbers[:, INDEX["/"]] = np.maximum.reduce([numbers[:, INDEX["/"]], at("-") - 1, at("1", "I") - 1.2])
    numbers[:, INDEX["X"]] = np.maximum(numbers[:, INDEX["X"]], at("E", "K") - 1.5)
    numbers[:, INDEX[","]] = np.maximum(numbers[:, INDEX[","]], at("."))
    return name, numbers, np.maximum(nothing, at("-")), numbers[:, 0]


def _total(nothing, cost):
    return np.r_[0, np.cumsum(np.maximum(nothing, -cost))].astype(np.float32)


class Decoder:
    """names, sets: [(shape, cost)]"""

    def __init__(self, names, sets):
        self.names, self.sets = Lexicon(names), Lexicon(sets, backwards=True)
        tail = [(n, 1.0 + 0.25 * (n in "123")) for n in NUMBERS] + [(w, 2.0) for w in WORDS] + HOLDS + [(j, 2.5) for j in "-/+"]
        self.tail, self.tail_backwards = Lexicon(tail), Lexicon(tail, backwards=True)

    def line(self, steps):
        """(score of every name, score of every notation, best score without sets) for one line."""
        name, numbers, stroke, nothing = contexts(steps)
        head, gap, tail = _total(stroke, HEAD), _total(stroke, GAP), _total(nothing, TAIL)
        back = repeated(numbers[::-1], self.tail_backwards, tail[-1] - tail[::-1])
        by_name = sweep(name, self.names, head)
        by_sets = sweep(numbers[::-1], self.sets, back)[::-1]
        alone = back[::-1] - NO_SETS
        follows = np.maximum.accumulate((gap + np.maximum(by_sets.max(1), alone))[::-1])[::-1] - gap
        precedes = gap + np.maximum.accumulate(by_name.max(1) - gap)
        return (by_name + follows[:, None]).max(0), (precedes[:, None] + by_sets).max(0), float((precedes + alone).max())

    def place(self, steps, name=None, sets=None):
        """
        Where the given name and notation are on the line, and what follows them:
        [(kind, entry, from, to, cost for each letter against the likeliest reading)], kind "name", "sets" or "tail".
        """
        as_name, numbers, stroke, nothing = contexts(steps)
        tokens = [(shape, cost, "tail") for shape, cost in self.tail.entries]
        start = 0 if name or sets else 3
        chains = ([(name, 0.0, "name", 0, 1)] if name else []) + ([(sets, 0.0, "sets", 1 if name else 0, 2)] if sets else [])
        last = 2 if sets else 1 if name else 3
        chains += [(shape, cost, kind, last, last) for shape, cost, kind in tokens]
        symbol = np.array([INDEX[c] for shape, *_ in chains for c in shape])
        length = np.array([len(shape) for shape, *_ in chains])
        first = np.r_[0, np.cumsum(length)[:-1]]
        ends = first + length - 1
        of_name = np.zeros(len(symbol), bool)
        if name:
            of_name[:len(name)] = True
        double = np.r_[False, symbol[1:] == symbol[:-1]]
        double[first] = False
        cost, source, target = np.array([c[1] for c in chains]), np.array([c[3] for c in chains]), np.array([c[4] for c in chains])
        likely = np.where(of_name, as_name[:, symbol], numbers[:, symbol])
        rest = np.where(of_name[None, :], as_name[:, :1], numbers[:, :1])
        # Score of being in a state, and the last thing found on the way there.
        state, past = np.full(4, NEVER), np.zeros(4, int)
        state[start] = 0
        found = [None]
        on, gap = np.full(len(symbol), NEVER), np.full(len(symbol), NEVER)
        on_past, gap_past = np.zeros((2, len(symbol)), int)  # what was found before this chain
        on_from, gap_from = np.zeros((2, len(symbol)), int)  # step where this chain started
        skip = [np.maximum(stroke, -HEAD), np.maximum(stroke, -GAP), np.maximum(nothing, -TAIL), np.maximum(nothing, -TAIL)]
        if not sets:
            skip[1] = skip[2]
        for t in range(len(steps)):
            before = np.r_[NEVER, on[:-1]]
            before[double] = NEVER
            other = np.r_[NEVER, gap[:-1]]
            use = other > before
            enter, enter_past, enter_from = np.where(use, other, before), np.where(use, np.r_[0, gap_past[:-1]], np.r_[0, on_past[:-1]]), np.where(use, np.r_[0, gap_from[:-1]], np.r_[0, on_from[:-1]])
            enter[first], enter_past[first], enter_from[first] = state[source] - cost, past[source], t
            use = on > gap
            gap, gap_past, gap_from = np.maximum(gap, on) + rest[t], np.where(use, on_past, gap_past), np.where(use, on_from, gap_from)
            use = enter > on
            on, on_past, on_from = np.maximum(on, enter) + likely[t], np.where(use, enter_past, on_past), np.where(use, enter_from, on_from)
            state = state + [s[t] for s in skip]
            out = np.maximum(on[ends], gap[ends])
            for s in np.unique(target):
                k = np.flatnonzero(target == s)[out[target == s].argmax()]
                if out[k] > state[s]:
                    cell = ends[k]
                    a, b = (on_past, on_from) if on[cell] >= gap[cell] else (gap_past, gap_from)
                    found.append((int(k), int(b[cell]), t + 1, int(a[cell]), float(out[k])))
                    state[s], past[s] = out[k], len(found) - 1
        path, k = [], int(past[last])
        while k:
            chain, a, b, previous, _ = found[k]
            shape, _, kind, *_ = chains[chain]
            view = as_name if kind == "name" else numbers
            path.append((kind, shape, a, b, (float(view[a:b].max(1).sum()) - filled(view[a:b], shape)) / len(shape)))
            k = previous
        return path[::-1]


def filled(steps, shape):
    """Score of a chain that fills all the steps."""
    symbol = np.array([INDEX[c] for c in shape])
    on, gap = np.full(len(symbol), NEVER), np.full(len(symbol), NEVER)
    double = np.r_[False, symbol[1:] == symbol[:-1]]
    for t in range(len(steps)):
        enter = np.r_[NEVER, on[:-1]]
        enter[double] = NEVER
        enter = np.maximum(enter, np.r_[NEVER, gap[:-1]])
        if t == 0:
            enter[0] = 0
        gap = np.maximum(gap, on) + steps[t, 0]
        on = np.maximum(on, enter) + steps[t, symbol]
    return float(max(on[-1], gap[-1]))
