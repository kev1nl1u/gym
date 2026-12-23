"""The picture: from the photo of a sheet to a strip for every line written on it."""
import math
import statistics

import cv2
import numpy as np


# --- The sheet ------------------------------------------------------------------------

def trim_bars(img):
    """
    (left, top, right, bottom) of the photo inside a screenshot: the longest stretch of
    rows, then of columns, that are not the flat colour of the screen. Clock, captions
    and buttons do not count; a page that is flat all over is left as it is. The colour of a
    screen is exactly the same everywhere, the white of a sheet never is.
    """
    k = max(1, round(max(img.shape[:2]) / 800))
    img, full = img[::k, ::k], img.shape
    box = [0, 0, img.shape[1], img.shape[0]]
    for _ in range(2):
        for axis in (1, 0):
            view = img[box[1]:box[3], box[0]:box[2]]
            lines = (view if axis == 1 else view.transpose(1, 0, 2)).astype(np.int16)
            keep = np.ones(len(lines), bool)
            for edge in (lines[0], lines[-1]):
                colour = np.median(edge, axis=0)
                keep &= (np.abs(lines - colour).max(axis=2) < 2).mean(axis=1) < 0.65
            # Close the short gaps, then take the longest stretch.
            gap = max(3, len(lines) // 40) | 1
            keep = cv2.morphologyEx(keep.astype(np.uint8)[:, None], cv2.MORPH_CLOSE, np.ones((gap, 1), np.uint8))[:, 0]
            steps = np.flatnonzero(np.diff(np.concatenate([[0], keep, [0]])))
            runs = [(int(a), int(b)) for a, b in zip(steps[::2], steps[1::2])]
            start, stop = max(runs, key=lambda r: r[1] - r[0], default=(0, 0))
            if stop - start >= len(lines) * 0.25:
                box[axis], box[axis + 2] = box[axis] + start, box[axis] + stop
    # A cut stays a pixel inside the photo, an untouched side is the whole side.
    cut = [box[0] * k + (k if box[0] else 0), box[1] * k + (k if box[1] else 0), (box[2] - 1) * k, (box[3] - 1) * k]
    return cut[0], cut[1], full[1] if box[2] == img.shape[1] else cut[2], full[0] if box[3] == img.shape[0] else cut[3]


def keeps(box, texts):
    """
    True when a cut leaves nothing written out. The clock and the buttons of a phone are small; the
    white between two lines of a sheet can look like a bar too, and cost half of it.
    """
    if not len(texts):
        return True
    centre, size = texts.mean(axis=1), texts.max(axis=1) - texts.min(axis=1)
    out = ((centre < box[:2]) | (centre > box[2:])).any(axis=1)
    return float(size[out].prod(axis=1).sum()) < 0.06 * float(size.prod(axis=1).sum())


def corners(contour):
    """The four corners of a shape that is nearly a rectangle, clockwise from the top left, or None."""
    hull = cv2.convexHull(contour)
    area, length = cv2.contourArea(hull), cv2.arcLength(hull, True)
    if cv2.contourArea(contour) < 0.9 * area:
        return None
    for eps in np.arange(0.01, 0.1, 0.005):
        quad = cv2.approxPolyDP(hull, eps * length, True)
        if len(quad) <= 4:
            break
    if len(quad) != 4 or not 0.93 < cv2.contourArea(quad) / area < 1.07:
        return None
    p = quad.reshape(4, 2).astype(np.float32)
    total, diff = p.sum(1), p[:, 0] - p[:, 1]
    p = p[[total.argmin(), diff.argmax(), total.argmax(), diff.argmin()]]
    for i in range(4):
        a, b = p[i - 1] - p[i], p[(i + 1) % 4] - p[i]
        if abs(np.dot(a, b)) > 0.27 * np.linalg.norm(a) * np.linalg.norm(b):
            return None  # not between 75 and 105 degrees
    return p


def find_sheet(img, text):
    """
    Corners of the sheet of paper, or None when its edge is not certain.
    text: centres of the written lines, which have to stay inside.
    """
    h, w = img.shape[:2]
    k = 700 / max(h, w)
    small = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    H, W = small.shape[:2]
    lab = cv2.cvtColor(small, cv2.COLOR_BGR2LAB).astype(np.float32)
    # Paper is light and has little colour. The writing is filled before looking for the edge.
    paper = np.clip(lab[..., 0] - 1.2 * np.hypot(lab[..., 1] - 128, lab[..., 2] - 128), 0, 255).astype(np.uint8)
    paper = cv2.GaussianBlur(cv2.morphologyEx(paper, cv2.MORPH_CLOSE, np.ones((17, 17), np.uint8)), (0, 0), 1.5)

    def light(points):
        x, y = np.clip(points[:, 0], 0, W - 1).astype(int), np.clip(points[:, 1], 0, H - 1).astype(int)
        return paper[y, x].astype(float)

    def contrast(p):
        """(sides in sight, weakest step from paper to background); the edge of the photo is not a side."""
        centre, worst, sides = p.mean(0), 255.0, 0
        for i in range(4):
            a, b = p[i], p[(i + 1) % 4]
            line = a + np.linspace(0.08, 0.92, 40)[:, None] * (b - a)
            normal = np.array([(b - a)[1], -(b - a)[0]]) / (np.linalg.norm(b - a) + 1e-6)
            if np.dot(normal, a - centre) < 0:
                normal = -normal
            out, ins = line + 9 * normal, line - 9 * normal
            seen = (out[:, 0] >= 0) & (out[:, 0] < W) & (out[:, 1] >= 0) & (out[:, 1] < H)
            if seen.mean() < 0.5:
                continue
            sides += 1
            worst = min(worst, float(np.percentile((light(ins) - light(out))[seen], 25)))
        return sides, worst

    best, best_edge = None, (0, 0.0)
    for level in range(24, 232, 6):
        mask = cv2.morphologyEx((paper > level).astype(np.uint8), cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
        found, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        big = max(found, key=cv2.contourArea, default=None)
        if big is None or cv2.contourArea(big) < 0.2 * H * W:
            continue
        p = corners(big)
        if p is None:
            continue
        inside = [cv2.pointPolygonTest(p.reshape(-1, 1, 2), (float(x * k), float(y * k)), False) >= 0 for x, y in text]
        # The clock or a button of the phone may stay out, a line of the sheet may not.
        if len(inside) and np.mean(inside) < 0.94:
            continue
        # The more sides are really seen, the surer the edge; then the sharper the better.
        edge = contrast(p)
        if edge[0] and edge[1] >= 14 and edge > best_edge:
            best, best_edge = p, edge
    return None if best is None else best / k


def straighten(img, p, boxes):
    """The sheet alone, seen from the front, and the text boxes on it."""
    width = int(max(np.linalg.norm(p[1] - p[0]), np.linalg.norm(p[2] - p[3])))
    height = int(max(np.linalg.norm(p[3] - p[0]), np.linalg.norm(p[2] - p[1])))
    turn = cv2.getPerspectiveTransform(p, np.array([[0, 0], [width, 0], [width, height], [0, height]], np.float32))
    boxes = cv2.perspectiveTransform(boxes.astype(np.float32).reshape(-1, 1, 2), turn).reshape(-1, 4, 2)
    # The clock or a button of the phone stay out with the background.
    x, y = boxes.mean(axis=1).T
    boxes = boxes[(x > 0) & (y > 0) & (x < width) & (y < height)]
    # A worn corner must not cost the last digit of a word written up to the edge.
    low = np.clip(boxes.min(axis=(0, 1)) - 6, [-0.04 * width, -0.04 * height], -4) if len(boxes) else np.array([-4, -4])
    high = np.clip(boxes.max(axis=(0, 1)) + 6, [width + 4, height + 4], [1.04 * width, 1.04 * height]) if len(boxes) else np.array([width + 4, height + 4])
    shift = np.array([[1, 0, -low[0]], [0, 1, -low[1]], [0, 0, 1]])
    size = tuple(int(v) for v in high - low)
    return cv2.warpPerspective(img, shift @ turn, size, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), boxes - low.astype(np.float32)


# --- Pen and pencil -----------------------------------------------------------------------

def pen_only(img):
    """
    The trainer writes in pen, the owner notes the weights in pencil, often on top of it: the picture
    without the pencil, or as it is when the pen has no colour of its own. With it, the colour of the
    ink [a, b, share of the writing that has it]: the same on the two sides of a sheet.
    """
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    small = cv2.resize(lab, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    size = max(31, int(min(img.shape[:2]) / 40) | 1)
    paper = np.stack([cv2.medianBlur(small[..., c].astype(np.uint8), size) for c in range(3)], -1).astype(np.float32)
    paper = cv2.resize(paper, (img.shape[1], img.shape[0]))
    dark = np.maximum(paper[..., 0] - lab[..., 0], 0)
    a, b = lab[..., 1] - paper[..., 1], lab[..., 2] - paper[..., 2]
    coloured = (dark > 35) & (np.hypot(a, b) > 9)
    share = float(coloured.sum() / max(1, (dark > 35).sum()))
    ink = [round(float(v), 2) for v in ((a[coloured].mean(), b[coloured].mean(), share) if share > 0.1 else (0, 0, share))]
    if share < 0.25:
        return img, ink
    hue = np.array([a[coloured].sum(), b[coloured].sum()])
    hue /= np.linalg.norm(hue)
    # Colour for each unit of dark: about 0 for pencil and print, 0.15 to 0.4 for a pen. JPEG keeps
    # colour at half the size, so both are averaged over a few pixels.
    mean = lambda x: cv2.GaussianBlur(x, (0, 0), 2.2)
    pencil = (dark > 3) & (mean(a * hue[0] + b * hue[1]) / (mean(dark) + 1.5) <= 0.10)
    lab[pencil] = paper[pencil]
    return cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR), ink


def strokes(img, size=31):
    """How dark every pixel is, thin strokes only: not the background around the sheet, nor shadows."""
    grey = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    ink = cv2.morphologyEx(grey, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    h, w = grey.shape
    _, label, box, _ = cv2.connectedComponentsWithStats((ink > 18).astype(np.uint8))
    x, y, bw, bh = box[:, 0], box[:, 1], box[:, 2], box[:, 3]
    edge = ((x < 3) | (y < 3) | (x + bw > w - 3) | (y + bh > h - 3)) & (np.maximum(bw, bh) > 0.05 * w)
    edge[0] = False
    ink[edge[label]] = 0
    return ink.astype(np.float32)


# --- Lines ------------------------------------------------------------------------------------

def slope(boxes, heights):
    """Tilt of the written lines: the one that piles the boxes up on the fewest heights."""
    typical = float(np.median(heights))
    points = []
    for b in boxes:
        left, right = (b[0] + b[3]) / 2, (b[1] + b[2]) / 2
        points.append(left + (right - left) * np.linspace(0, 1, max(2, int(np.linalg.norm(right - left) / (typical / 2))) + 1)[:, None])
    points = np.concatenate(points)
    best = (0, 0.0)
    for tilt in np.arange(-0.09, 0.0901, 0.005):
        y = points[:, 1] - tilt * points[:, 0]
        pile = np.bincount(np.round((y - y.min()) / (typical / 5)).astype(int)).astype(np.float32)
        score = float((np.convolve(pile, [0.5, 1, 0.5]) ** 2).sum()) * (1 - abs(tilt) * 0.3)
        best = max(best, (score, float(tilt)))
    return best[1]


def group(boxes):
    """Boxes of each written line, left to right: every box is tied to the one that follows it at the same height."""
    boxes = [np.asarray(b, np.float32) for b in boxes]
    area = [cv2.contourArea(b) for b in boxes]

    def within(i, j):
        """The same writing can be found twice, alone and with what is next to it."""
        return (area[i], i) < (area[j], j) and cv2.intersectConvexConvex(boxes[i], boxes[j])[0] > 0.7 * area[i]

    boxes = np.asarray([b for i, b in enumerate(boxes) if not any(within(i, j) for j in range(len(boxes)) if j != i)], np.float32)
    n = len(boxes)
    if not n:
        return []
    width, height = np.linalg.norm(boxes[:, 1] - boxes[:, 0], axis=1), np.linalg.norm(boxes[:, 3] - boxes[:, 0], axis=1)
    wide = width > 2.5 * height
    typical = float(np.median(height[wide] if wide.any() else height))
    tilt = slope(boxes, height)
    x0, x1, centre, tall = boxes[..., 0].min(1), boxes[..., 0].max(1), boxes.mean(1), height > 1.35 * typical
    # Height of the two ends of every box, on its own middle line when it is long enough to have one.
    rise = (boxes[:, 1, 1] + boxes[:, 2, 1] - boxes[:, 0, 1] - boxes[:, 3, 1]) / np.maximum(1, boxes[:, 1, 0] + boxes[:, 2, 0] - boxes[:, 0, 0] - boxes[:, 3, 0])
    rise = np.where(width > 4 * height, np.clip(rise, tilt - 0.03, tilt + 0.03), tilt)
    left, right = centre[:, 1] - rise * (centre[:, 0] - x0), centre[:, 1] + rise * (x1 - centre[:, 0])
    after, before = [-1] * n, [-1] * n

    def tie(allowed, limit):
        pairs = []
        for i in range(n):
            for j in range(n):
                if i == j or centre[j, 0] <= centre[i, 0] or not allowed(i, j):
                    continue
                over = x1[i] - x0[j]
                if over > 0.45 * min(width[i], width[j]) and over > 0.4 * typical:
                    continue
                step = abs(left[j] - (right[i] + tilt * (x0[j] - x1[i]))) / typical
                if step < limit:
                    pairs.append((step + 0.012 * max(0, x0[j] - x1[i]) / typical, i, j))
        for _, i, j in sorted(pairs):
            if after[i] < 0 and before[j] < 0:
                end = j  # never a loop
                while after[end] >= 0:
                    end = after[end]
                if end != i:
                    after[i], before[j] = j, i

    tie(lambda i, j: not tall[i] and not tall[j], 0.55)
    tie(lambda i, j: True, 0.8)  # a brace is as high as two lines: last
    lines = []
    for i in range(n):
        if before[i] < 0:
            line = [i]
            while after[line[-1]] >= 0:
                line.append(after[line[-1]])
            lines.append(line)
    y = centre[:, 1] - tilt * centre[:, 0]
    lines.sort(key=lambda line: float(np.average(y[line], weights=width[line])))
    return [boxes[line] for line in lines]


def rules(ink, share=0.19):
    """Heights of the long lines drawn across the sheet between one day and the next."""
    k = 0.5
    ink = (cv2.resize(ink, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) > 12).astype(np.uint8)
    h, w = ink.shape
    found = cv2.HoughLinesP(ink * 255, 1, np.pi / 720, int(0.055 * w), minLineLength=int(share * w), maxLineGap=int(0.02 * w))
    out = []
    for x0, y0, x1, y1 in sorted(([int(v) for v in line.reshape(4)] for line in (found if found is not None else [])), key=lambda l: -abs(l[2] - l[0])):
        if x1 < x0:
            x0, y0, x1, y1 = x1, y1, x0, y0
        if x1 - x0 < share * w or abs(y1 - y0) > 0.12 * (x1 - x0):
            continue
        x = np.arange(x0, x1 + 1)
        y = y0 + (y1 - y0) * (x - x0) / (x1 - x0)
        covered = lambda band: np.max([ink[np.clip((y + d).astype(int), 0, h - 1), x] for d in band], axis=0).mean()
        far = int(0.011 * w)
        # An underlined word has letters right above; the next day starts a little below.
        if covered(range(-3, 4)) < 0.9 or covered(range(-3 * far, -far)) > 0.15 or covered(range(-7, -3)) > 0.15 or covered(range(4, 8)) > 0.3:
            continue
        middle = (y0 + y1) / 2 / k
        if all(abs(middle - other) > 0.03 * w / k for other in out):
            out.append(middle)
    return sorted(out)


def axis(boxes):
    """A line as y = m x + q, with the mean height of its boxes and where it starts and ends: (m, q, height, start, end)."""
    boxes = np.asarray(boxes, np.float32)
    weight = np.linalg.norm(boxes[:, 1] - boxes[:, 0], axis=1)
    x, y = boxes[..., 0].mean(1), boxes[..., 1].mean(1)
    height = float(np.average(np.linalg.norm(boxes[:, 3] - boxes[:, 0], axis=1), weights=weight))
    if len(boxes) > 1 and x.max() - x.min() > 2 * height:
        m, q = np.polyfit(x, y, 1, w=np.sqrt(weight))
    else:
        long = weight.argmax()
        m = float((boxes[long][1] - boxes[long][0])[1] / max(1, (boxes[long][1] - boxes[long][0])[0]))
        q = float(y[long] - m * x[long])
    return float(m), float(q), height, float(boxes[..., 0].min()), float(boxes[..., 0].max())


def extent(ink, line, above, below):
    """Top and bottom of the letters of a line, from its axis: a big "A:" before it must not make the rest small."""
    m, q, height, start, end = line
    middle = (start + end) / 2
    room = lambda other: abs(other[0] * middle + other[1] - m * middle - q) if other else 9e9
    strip = cut(ink, line, -1.05 * height, 1.05 * height, cv2.INTER_AREA)
    dark = (strip > max(10, 0.22 * np.percentile(strip, 99.5))).astype(np.uint8)
    box = cv2.connectedComponentsWithStats(dark, connectivity=8)[2][1:]
    centre = len(strip) / 2
    # Strokes whose middle is on the line are its letters; the others belong to the lines above and below.
    own = box[(np.abs(box[:, 1] + box[:, 3] / 2 - centre) < min(0.42 * height, 0.55 * min(room(above), room(below))))
              & (box[:, 3] > 0.16 * height) & (box[:, 3] < 1.7 * height) & (box[:, 4] > 10)]
    if not len(own):
        return -0.5 * height, 0.5 * height
    weight = np.minimum(own[:, 2].astype(float), 2.5 * height)

    def part(values, share):
        order = np.argsort(values)
        total = np.cumsum(weight[order])
        return float(values[order][np.searchsorted(total, share * total[-1])]) - centre

    return part(own[:, 1], 0.22), part(own[:, 1] + own[:, 3], 0.78)


def quad(line, top, bottom):
    """Corners of the band around a line, between two distances from its axis."""
    m, q, height, start, end = line
    down = np.array([-m, 1]) / math.hypot(m, 1)
    at = lambda x, offset: np.array([x, m * x + q]) + down * offset
    start, end = start - 0.15 * height, end + 0.15 * height
    return np.array([at(start, top), at(end, top), at(end, bottom), at(start, bottom)], np.float32)


def cut(img, line, top, bottom, flags=cv2.INTER_CUBIC):
    corner = quad(line, top, bottom)
    w, h = max(8, int(np.linalg.norm(corner[1] - corner[0]))), max(8, int(np.linalg.norm(corner[3] - corner[0])))
    turn = cv2.getPerspectiveTransform(corner, np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32))
    return cv2.warpPerspective(img, turn, (w, h), flags=flags, borderMode=cv2.BORDER_REPLICATE)


def bands(ink, lines):
    """(top, bottom) of every line from its axis; none is much smaller or bigger than the others of the sheet."""
    around = lambda i: (lines[i - 1] if i else None, lines[i + 1] if i + 1 < len(lines) else None)
    found = [extent(ink, line, *around(i)) for i, line in enumerate(lines)]
    high = [max(bottom - top, 0.42 * line[2]) for (top, bottom), line in zip(found, lines)]
    typical = statistics.median(high) if high else 0
    out = []
    for (top, bottom), h in zip(found, high):
        half = min(max(h, 0.75 * typical), 1.3 * typical) / 2
        out.append(((top + bottom) / 2 - half, (top + bottom) / 2 + half))
    return out


def strips(img, lines, spans, margin):
    """Every line cut out straight, with some room above and below."""
    return [cut(img, line, top - margin * (bottom - top), bottom + margin * (bottom - top)) for line, (top, bottom) in zip(lines, spans)]


# --- The rows as the owner sees them ------------------------------------------------------------

PAPER = 228  # brightness of clean paper, the same as .strip in public/style.css


def numbers(x, y, w, h, area, letters):
    """Which marks make one number: digits side by side at the same height, with their comma. The first mark is the paper."""
    group = np.arange(len(x))
    # Dust is not worth the time.
    order = np.argsort(-area)[1:3000]
    order = order[area[order] > 0.01 * letters ** 2]
    order = order[np.argsort(x[order])]
    for n, i in enumerate(order):
        for j in order[n + 1:]:
            if x[j] - x[i] - w[i] > 0.5 * letters:
                if x[j] - x[i] > 6 * letters:
                    break
                continue
            shared = min(y[i] + h[i], y[j] + h[j]) - max(y[i], y[j])
            if shared > 0.45 * min(h[i], h[j]) and max(h[i], h[j]) < 2.2 * letters:
                group[group == group[j]] = group[i]
    return group


def pieces(lines, words, letters):
    """
    For every line, the other one it is a piece of, or -1: a few signs found alone in a gap of the line beside them,
    like the repetitions between a name and a brace.
    """
    sides = [np.stack([np.asarray(b)[..., 0].min(1), np.asarray(b)[..., 0].max(1)], 1) for b in words]
    whole = [-1] * len(lines)
    for i, (m, q, _, start, end) in enumerate(lines):
        at, best = (start + end) / 2, 0.8 * letters
        if len(sides[i]) > 1 or end - start > 7 * letters:
            continue
        for j in (i - 1, i + 1):
            if not 0 <= j < len(lines) or lines[j][4] - lines[j][3] <= end - start or not lines[j][3] < at < lines[j][4]:
                continue
            away = abs((lines[j][0] - m) * at + lines[j][1] - q)
            free = all(min(end, b) - max(start, a) < 0.5 * letters for a, b in sides[j])
            if free and away < best:
                whole[i], best = j, away
    return whole


def pictures(img, pen, lines, spans, words):
    """
    A clean picture of every line: all that is written there, from the first letter to the last number noted
    beside it or above it, straight, on even light, without the lines around it.
    pen: the page without the pencil, see pen_only. words: corners of the text boxes of every line.
    """
    if not lines:
        return []
    h, w = img.shape[:2]
    letters = statistics.median(bottom - top for top, bottom in spans)
    small = cv2.resize(img, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    paper = cv2.medianBlur(small, max(31, int(min(h, w) / 40) | 1))
    light = cv2.cvtColor(paper, cv2.COLOR_BGR2GRAY).astype(np.float32)
    # What is around the sheet is darker than it, or has another light.
    sheet = cv2.resize((light > 0.72 * np.median(light)).astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST).astype(bool)
    even = np.clip(img.astype(np.float32) / np.maximum(cv2.resize(paper, (w, h)).astype(np.float32), 1), 0, 1.02)
    ink, inked = strokes(img), strokes(pen) > 18
    noted = (ink > 14) & ~cv2.dilate(inked.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) if pen is not img else np.zeros((h, w), bool)
    axes = [(m, q, (top + bottom) / 2) for (m, q, *_), (top, bottom) in zip(lines, spans)]
    heights = lambda x: np.stack([m * x + q + middle for m, q, middle in axes])  # of every line at x
    # The edge of the sheet and what is beyond it are not writing.
    border = int(0.012 * w)
    sheet[:, :border] = sheet[:, w - border:] = False
    middle_of_sheet = cv2.erode(sheet.astype(np.uint8), np.ones((1, max(3, int(0.8 * letters))), np.uint8)).astype(bool)

    def marks(mask):
        """(label of every pixel, x, y, width, height, area, on the sheet) of the separate marks."""
        _, label, box, centre = cv2.connectedComponentsWithStats(mask.astype(np.uint8))
        cx, cy = np.nan_to_num(centre).astype(int).T
        return label, *box.T.astype(float), middle_of_sheet[np.clip(cy, 0, h - 1), np.clip(cx, 0, w - 1)]

    # Marks in pen belong to the line whose letters they are as high as: the tail of a 4 reaches the next one. Two
    # letters that touch, one over the other, are of both lines, like a brace.
    pen_label, x, y, bw, bh, area, inside = marks(inked)
    centre = heights(x + bw / 2)
    half = np.array([(bottom - top) / 2 for top, bottom in spans])[:, None]
    shared = np.minimum(centre + half, y + bh) - np.maximum(centre - half, y)
    # Words are between the start and the end of their line; what is outside of all of them, of the closest one.
    starts, ends = np.array([[line[3], line[4]] for line in lines]).T[:, :, None]
    across = np.maximum(0, np.maximum(starts - x - bw / 2, x + bw / 2 - ends)) / letters
    owner = (shared / half - 0.2 * np.abs(centre - y - bh / 2) / letters - 0.5 * np.minimum(across, 4)).argmax(0)
    tall = bh > 2.2 * letters
    if len(lines) > 1:
        tall |= (bh > 1.2 * letters) & (np.sort(shared / half, axis=0)[-2] > 0.9)
    big = area > 0.02 * letters ** 2
    # Within a line it is writing also where the sheet is in the shade.
    level = np.take_along_axis(np.abs(centre - y - bh / 2), owner[None], 0)[0]
    good = big & (inside | (across.min(0) < 1)) & (tall | (level < 1.1 * letters))
    # Pencil notes, whole numbers: beside a line they are its own; between two, of the one below when they are over
    # its words, otherwise they can be of either.
    note_label, nx, ny, nw, nh, narea, inside = marks(cv2.dilate(noted.astype(np.uint8), np.ones((3, 3), np.uint8)))
    number = numbers(nx, ny, nw, nh, narea, letters)
    share = np.maximum(1e-9, np.bincount(number, narea)[number])
    middle, level = (np.bincount(number, narea * v)[number] / share for v in (nx + nw / 2, ny + nh / 2))
    up = heights(middle) - level  # how far they are above the middle of every line
    notes = (inside & (nh < 5 * letters)) & (np.bincount(number, np.maximum(nw, nh) * inside)[number] > 0.55 * letters)
    reach = []
    for i, (_, _, _, _, end) in enumerate(lines):
        above = up[i] - up[i - 1] if i else np.full_like(up[i], 9 * letters)
        below = up[i + 1] - up[i] if i + 1 < len(lines) else np.full_like(up[i], 9 * letters)
        beyond = middle > end - 0.5 * letters
        higher = np.where(beyond, 0.72 * above, above - 0.45 * letters)
        lower = np.where(beyond, 0.72 * below, below - 0.45 * letters)
        reach.append(notes & (up[i] < np.minimum(higher, 2.6 * letters)) & (-up[i] < np.minimum(lower, 1.9 * letters)))
    for i in range(len(lines) - 1):
        reach[i] &= ~(reach[i + 1] & (up[i] < -0.55 * letters) & (middle < lines[i][4] - 0.5 * letters))

    whole = np.array(pieces(lines, words, letters))
    out = []
    for i, ((m, q, _, start, end), (top, bottom)) in enumerate(zip(lines, spans)):
        mine = reach[i]
        own = good & ~tall & ((owner == i) | (whole[owner] == i))
        centre = x + bw / 2
        beside = good & tall & (y < m * centre + q + bottom) & (y + bh > m * centre + q + top) & (centre > start - 2 * letters) & (centre < end + 2 * letters)
        own[0] = beside[0] = mine[0] = False
        # From the axis of the line: where every mark begins and ends.
        reaches = lambda which, left, over, wide, high: np.stack([left, left + wide, over - m * (left + wide / 2) - q, over + high - m * (left + wide / 2) - q])[:, which]
        spots = np.concatenate([np.array([[start], [end], [top], [bottom]]), reaches(own, x, y, bw, bh), reaches(mine, nx, ny, nw, nh), reaches(beside, x, y, bw, bh)[:2].tolist() + [np.full(beside.sum(), top), np.full(beside.sum(), bottom)]], 1)
        margin = 0.3 * letters
        left, right = max(0, spots[0].min() - margin), min(w, spots[1].max() + margin)
        high, low = spots[2].min() - margin, spots[3].max() + margin

        corner = np.array([[at, m * at + q + offset] for at, offset in ((left, high), (right, high), (right, low), (left, low))], np.float32)
        (x0, y0), (x1, y1) = np.floor(corner.min(0)).astype(int), np.ceil(corner.max(0)).astype(int)
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
        window = (slice(y0, y1), slice(x0, x1))
        spread = lambda mask, size: cv2.dilate(mask.astype(np.uint8), np.ones((size, size), np.uint8)).astype(bool)
        noted_here = noted[window]
        others = (big & ~own & ~beside)[pen_label[window]] & (pen_label[window] > 0) | (notes & ~mine)[note_label[window]] & noted_here
        words = (own | beside)[pen_label[window]] | mine[note_label[window]] & noted_here
        # Full stops and commas are too small to be told from dust, except beside a word.
        points = (ink[window] > 14) & spread(words, int(0.9 * letters) | 1) & ~spread(others, 5)
        row = even[window].copy()
        # All the rest is paper.
        row[~spread(words | points, 3)] = 1
        # Pencil is faint: a little darker.
        faint = spread((words | points) & noted_here, 3) & ~inked[window]
        row[faint] = np.clip(1 - 1.5 * (1 - row[faint]), 0, 1)
        size = (max(8, int(right - left)), max(8, int(low - high)))
        turn = cv2.getPerspectiveTransform(corner - np.array([x0, y0], np.float32), np.array([[0, 0], [size[0], 0], size, [0, size[1]]], np.float32))
        out.append(cv2.warpPerspective(np.clip(row * PAPER, 0, 255).astype(np.uint8), turn, size, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE))
    return out
