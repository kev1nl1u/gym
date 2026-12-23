"""Read a photo of a workout sheet and print what is on its lines as JSON.

Usage: ocr.py IMAGE SHEET ROWS < WORDS    WORDS: {"names": [[shape, cost], ...], "sets": [[shape, cost], ...]}
       ocr.py --setup                     downloads the models and prepares the reader

Every line comes with the names and the notations that explain it best, each with its score: which
ones are right is decided where the whole plan is known (server/compose.js). Only the pen is read:
the weights the owner noted in pencil are left to them.

SHEET is where the picture of the sheet alone is written, when it is not the whole IMAGE ("cut" in
the answer): no bars of a screenshot, no background, upright and seen from the front. Where the
edge is not certain, or a cut would leave writing out, nothing is cut. ROWS is one picture with all
the lines of the sheet, clean and one under the other ("view": top, width and height of each in it).

The PP-OCRv6 networks run on the CPU: no language model, no connection once they are there.
"""
import json
import math
import pathlib
import sys

import cv2
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # python -I leaves it out
import page
from hand import DIGITS, INDEX, Decoder, Lexicon, Reader, alike, free, sweep

BODY = HERE / "models" / "body.onnx"


def detector(kind):
    from rapidocr import ModelType, RapidOCR
    return RapidOCR(params={
        "Global.log_level": "error", "Global.use_cls": False, "Global.use_rec": False, "Global.max_side_len": 4000,
        "Det.model_type": getattr(ModelType, kind), "Det.limit_type": "max", "Det.limit_side_len": 1280,
        # Below the default: faint or crowded lines are found too.
        "Det.box_thresh": 0.3,
    })


def find(engine, img):
    """Corners of every text box."""
    found = engine(img, use_det=True, use_rec=False)
    return np.array(found.boxes, np.float32) if found.boxes is not None else np.empty((0, 4, 2), np.float32)


def upright(reader, img, boxes):
    """How many clockwise quarter turns put the page upright (0-3)."""
    sides = [(math.dist(b[0], b[1]), math.dist(b[0], b[3])) for b in boxes]
    longest = sorted(range(len(boxes)), key=lambda i: -max(sides[i]))[:10]
    if not longest:
        return 0
    # Written lines are wide: tall boxes mean that the page lies on its side.
    lying = sum(h > w for w, h in (sides[i] for i in longest)) > len(longest) / 2
    strips = []
    for i in longest[2:6] or longest:
        (x0, y0), (x1, y1) = boxes[i].min(axis=0).astype(int), boxes[i].max(axis=0).astype(int)
        strip = img[max(0, y0):y1, max(0, x0):x1]
        strip = np.rot90(strip, -1) if lying else strip
        strips.append(np.ascontiguousarray(strip[:, :8 * len(strip)]))
    turned = [np.ascontiguousarray(np.rot90(s, 2)) for s in strips]
    # The right way up letters are clear: the likelihood of the best one, step by step.
    clear = lambda steps: float(sum(np.exp(s[:, 1:].max(1)).sum() for s in steps))
    seen = reader.read(strips + turned)
    return (1 if lying else 0) + (2 if clear(seen[len(strips):]) > clear(seen[:len(strips)]) else 0)


def dates():
    days, months = [[str(n) for n in range(1, last + 1)] + [f"0{n}" for n in range(1, 10)] for last in (31, 12)]
    return [(d + m + y, 0.0 if y else 0.4) for d in days for m in months for y in ["", *map(str, range(20, 40))]]


def read_date(steps, lexicon):
    """[day, month, year or None] when the line is a date."""
    text = free(steps)
    if sum(c.isdigit() for c in text) < 3 or letters(text) > 3:
        return None
    numbers = alike(np.maximum(steps, -7), DIGITS)
    numbers[:, 0] = np.max([steps[:, 0], *(steps[:, INDEX[c]] - 0.2 for c in " .-/°,'"), *(steps[:, INDEX[c]] - 1 for c in "IL")], axis=0)
    score = sweep(numbers, lexicon, np.r_[0, np.cumsum(np.maximum(numbers[:, 0], -2.5))].astype(np.float32))
    rest = np.cumsum(np.maximum(numbers[:, 0], -2.5)[::-1])[::-1]
    total = (score + np.r_[rest, 0][:, None]).max(0)
    best = int(total.argmax())
    shape = lexicon.entries[best][0]
    if (float(numbers.max(1).sum()) - float(total[best])) / len(shape) > 0.7:
        return None
    # The same digits can be split in two ways ("111"): the shortest day that leaves a month.
    for cut in (2, 1):
        for month in (2, 1):
            d, m, y = shape[:cut], shape[cut:cut + month], shape[cut + month:]
            if d and m and 1 <= int(d) <= 31 and 1 <= int(m) <= 12 and len(y) in (0, 2):
                return [int(d), int(m), 2000 + int(y) if y else None]
    return None


def letters(text):
    return sum(c.isalpha() for c in text)


def describe(steps, decoder, first=True):
    """The best explanations of one line, or of what is left of it after an exercise."""
    names, sets, bare = decoder.line(steps)
    top = lambda scores, n: [[int(i), round(float(scores[i]), 1)] for i in np.argsort(-scores)[:n]]
    out = {"names": top(names, 14), "sets": top(sets, 8)}
    shape = lambda lexicon, found: lexicon.entries[found[0][0]][0]

    def place():
        path = decoder.place(steps, shape(decoder.names, out["names"]), shape(decoder.sets, out["sets"]) if out["sets"][0][1] > bare else None)
        where = {kind: (a, b, fit) for kind, _, a, b, fit in path if kind != "tail"}
        return path, where, where["sets"][0] if "sets" in where else len(steps)

    path, where, c = place()
    # A name that leaves out many letters gives way to one nearly as good that explains them:
    # "ALZ FR" and "ALZ FR DISCO". A letter alone in front is the one of the day.
    written = letters(free(steps[:c]))
    left = lambda found: max(0, written - letters(decoder.names.entries[found[0]][0]))
    if left(out["names"][0]) > 3:
        better = [n for n in out["names"] if n[1] > out["names"][0][1] - 4 and left(n) + 3 <= left(out["names"][0])]
        if better:
            out["names"].remove(better[0])
            out["names"].insert(0, [better[0][0], out["names"][0][1]])
            path, where, c = place()
    a, b, fit = where.get("name", (0, len(steps), 9.0))
    after = free(steps[where["sets"][1]:]) if "sets" in where else ""
    out.update({
        "head": free(steps[:a]), "label": free(steps[a:c]), "written": free(steps[:c]), "fit": round(fit, 2),
        "setsFit": round(where["sets"][2], 2) if "sets" in where else None,
        "tail": [[token, round(cost, 2)] for kind, token, _, _, cost in path if kind == "tail"],
        # Letters after the sets that mean nothing: a part of the notation may have been missed.
        "loose": max(0, letters(after) - sum(letters(token) for kind, token, _, _, cost in path if kind == "tail" and cost < 1.2)),
    })
    # Two columns: letters left out by the best explanation can be another exercise.
    if first and "sets" in where and letters(free(steps)) - letters(shape(decoder.names, out["names"])) - letters(shape(decoder.sets, out["sets"])) > 4:
        named = lambda found, most: found["fit"] < most and len(shape(decoder.names, found["names"])) > 3
        for start in (0, b, where["sets"][1]):
            # It starts at the name found, or at the one after it.
            cut = a if start == 0 else start + describe(steps[start:], decoder, first=False)[1] if len(steps) - start > 8 else 0
            if letters(free(steps[:cut])) < 4 or letters(free(steps[cut:])) < 4:
                continue
            one, two = (describe(part, decoder, first=False)[0] for part in (steps[:cut], steps[cut:]))
            # The numbers of the first one are often squeezed in between.
            if named(two, 0.8) and two["setsFit"] is not None and two["setsFit"] < 0.8 and named(one, 0.8 if one["setsFit"] is not None else 0.4):
                return {**one, "also": two}
    if not first:
        return out, a
    return out


ROW_WIDTH = 1400  # pixels for the width of the sheet: enough for a phone or a small window


def stack(pictures, width):
    """The pictures of the lines one under the other, and where each one is: (image, [[top, width, height], ...])."""
    k = min(1, ROW_WIDTH / width)
    rows = [cv2.resize(p, (max(1, round(p.shape[1] * k)), max(1, round(p.shape[0] * k))), interpolation=cv2.INTER_AREA) for p in pictures]
    gap = 8
    places, top = [], 0
    for row in rows:
        places.append([top, row.shape[1], row.shape[0]])
        top += row.shape[0] + gap
    whole = np.full((max(1, top - gap), max((row.shape[1] for row in rows), default=1), 3), page.PAPER, np.uint8)
    for row, (y, w, h) in zip(rows, places):
        whole[y:y + h, :w] = row
    return whole, places


def read(img, reader, decoder, rows_file):
    """The lines of an upright page. Places are fractions of the page, those of the rows are pixels."""
    height, width = img.shape[:2]
    pen, colour = page.pen_only(img)
    words = page.group(find(detector("MEDIUM"), pen))
    lines = [page.axis(boxes) for boxes in words]
    ink = page.strokes(pen)
    spans = page.bands(ink, lines)
    rules = page.rules(ink)
    steps = reader.read(page.strips(pen, lines, spans, 0.16))
    result = [describe(s, decoder) for s in steps]
    lexicon = Lexicon(dates())
    middle = lambda line, x=None: line[0] * (width / 2 if x is None else x) + line[1]
    for i, (line, span, r) in enumerate(zip(lines, spans, result)):
        corner = page.quad(line, *span)
        (x0, y0), (x1, y1) = corner.min(0), corner.max(0)
        r["box"] = [round(float(v), 4) for v in (max(0, x0 / width), max(0, y0 / height), min(1, (x1 - x0) / width), (y1 - y0) / height)]
        r["ends"] = [round(float(v), 4) for v in (line[3] / width, middle(line, line[3]) / height, line[4] / width, middle(line, line[4]) / height)]
        r["text"] = free(steps[i])
        r["rule"] = any((middle(lines[i - 1]) if i else 0) < rule < middle(line) for rule in rules)
        r["date"] = read_date(steps[i], lexicon) if i < 3 and y0 < 0.3 * height else None

    rows, places = stack(page.pictures(img, pen, lines, spans, words), width)
    for r, place in zip(result, places):
        r["view"] = place
    cv2.imwrite(rows_file, rows, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return {"v": 2, "ink": colour, "rows": [rows.shape[1], rows.shape[0]], "lines": result}


def setup():
    """Downloads the networks and cuts the last layer off the recogniser: hand.npz takes its place."""
    import onnx
    import rapidocr
    from onnx import TensorProto, helper
    from rapidocr import ModelType, RapidOCR

    for kind in ("SMALL", "MEDIUM"):
        detector(kind)
    RapidOCR(params={"Rec.model_type": ModelType.SMALL})
    model = onnx.load(pathlib.Path(rapidocr.__file__).parent / "models" / "PP-OCRv6_rec_small.onnx")
    graph = model.graph
    last = next(n for n in reversed(graph.node) if n.op_type == "MatMul")
    features, weights = last.input
    size = next(i.dims[0] for i in graph.initializer if i.name == weights)
    after = {last.output[0]}
    for node in list(graph.node):
        if node is last or after & set(node.input):
            after |= set(node.output)
            graph.node.remove(node)
    used = {name for node in graph.node for name in node.input}
    for item in list(graph.initializer):
        if item.name not in used:
            graph.initializer.remove(item)
    del graph.output[:]
    graph.output.append(helper.make_tensor_value_info(features, TensorProto.FLOAT, ["n", "t", size]))
    BODY.parent.mkdir(exist_ok=True)
    onnx.save(model, BODY)


def main():
    if sys.argv[1] == "--setup":
        return setup()
    source, target, rows_file = sys.argv[1:4]
    words = json.load(sys.stdin)
    img = cv2.imread(source)
    if img is None:
        sys.exit("unreadable image")
    quick = detector("SMALL")
    bars = page.trim_bars(img)
    trimmed = bars != (0, 0, img.shape[1], img.shape[0]) and page.keeps(bars, find(quick, img))
    if trimmed:
        left, top, right, bottom = bars
        img = img[top:bottom, left:right]
    # Small writing, as in a screenshot, is found better when enlarged.
    zoom = min(1.6, max(1.0, 2200 / max(img.shape)))
    img = cv2.resize(img, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_CUBIC)
    reader = Reader(str(BODY), HERE / "hand.npz")
    boxes = find(quick, img)
    turns = upright(reader, img, boxes)
    if turns:
        img = np.ascontiguousarray(np.rot90(img, -turns))
        boxes = find(quick, img)
    paper = page.find_sheet(img, boxes.mean(axis=1)) if len(boxes) else None
    if paper is not None:
        img, boxes = page.straighten(img, paper, boxes)
    cut = bool(trimmed or turns or paper is not None)
    if cut:
        kept = cv2.resize(img, None, fx=1 / zoom, fy=1 / zoom, interpolation=cv2.INTER_AREA)
        cv2.imwrite(target, kept, [cv2.IMWRITE_JPEG_QUALITY, 92])
    print(json.dumps({"cut": cut, **read(img, reader, Decoder(words["names"], words["sets"]), rows_file)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
