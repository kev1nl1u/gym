#include "sheet.hpp"

#include <algorithm>
#include <cmath>
#include <map>
#include <numeric>
#include <optional>
#include <sstream>
#include <stdexcept>

#include <opencv2/geometry.hpp>
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>

#include "network.hpp"
#include "page.hpp"

namespace {

using cv::Mat;
using cv::Mat1b;
using cv::Mat1f;
using cv::Point2f;

// --- Where the writing is ---------------------------------------------------------------------

/** The smallest rectangle around some points, clockwise from the top left, and its shorter side. */
std::pair<Box, float> around(const std::vector<cv::Point>& points) {
    const cv::RotatedRect rect = cv::minAreaRect(points);
    Point2f p[4];
    rect.points(p);
    std::stable_sort(p, p + 4, [](Point2f a, Point2f b) { return a.x < b.x; });
    const bool left = p[1].y > p[0].y, right = p[3].y > p[2].y;
    return {{p[left ? 0 : 1], p[right ? 2 : 3], p[right ? 3 : 2], p[left ? 1 : 0]}, std::min(rect.size.width, rect.size.height)};
}

/** The network marks only the heart of every word: the points of a shape bigger by some pixels on every side, with round corners. */
std::vector<cv::Point> grow(const Box& box) {
    std::vector<cv::Point2d> p;
    for (const Point2f c : box) {
        const cv::Point2d whole(std::trunc(c.x), std::trunc(c.y));
        if (p.empty() || p.back() != whole) p.push_back(whole);
    }
    while (p.size() > 1 && p.front() == p.back()) p.pop_back();
    double area = 0, length = 0;
    for (int i = 0; i < 4; i++) {
        const cv::Point2d a = box[i], b = box[(i + 1) % 4];
        area += a.x * b.y - b.x * a.y, length += cv::norm(b - a);
    }
    const double by = std::abs(area) / 2 * 1.6 / length;
    std::vector<cv::Point> out;
    const auto round = [](double v) { return static_cast<int>(v < 0 ? v - 0.5 : v + 0.5); };
    const int n = static_cast<int>(p.size());
    if (n < 3) return out;
    const double steps = std::min(CV_PI / std::acos(1 - std::min(0.25, 0.25 * by) / by), by * CV_PI), turn = 2 * CV_PI / steps;
    std::vector<cv::Point2d> normal;
    for (int i = 0; i < n; i++) {
        const cv::Point2d along = p[(i + 1) % n] - p[i];
        normal.push_back(cv::Point2d(along.y, -along.x) / cv::norm(along));
    }
    for (int j = 0; j < n; j++) {
        const cv::Point2d before = normal[(j + n - 1) % n], after = normal[j];
        const double angle = std::atan2(before.x * after.y - after.x * before.y, before.dot(after));
        cv::Point2d at = before;
        const auto add = [&](cv::Point2d d) { out.emplace_back(round(p[j].x + d.x * by), round(p[j].y + d.y * by)); };
        for (int i = std::max(1, round(steps / (2 * CV_PI) * std::abs(angle))); i; i--) {
            add(at);
            at = {at.x * std::cos(turn) - std::sin(turn) * at.y, at.x * std::sin(turn) + at.y * std::cos(turn)};
        }
        add(after);
    }
    return out;
}

/** Corners of every text box, from the top of the page. */
std::vector<Box> find(const Network& detector, const Mat& img) {
    const double ratio = std::min(1.0, 1280.0 / std::max(img.rows, img.cols));
    const auto side = [&](int size) { return static_cast<int>(std::nearbyint(static_cast<int>(size * ratio) / 32.0)) * 32; };
    const int h = side(img.rows), w = side(img.cols);
    if (h <= 0 || w <= 0) return {};
    Mat small;
    cv::resize(img, small, {w, h});
    std::vector<float> input(3 * static_cast<size_t>(h) * w);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) {
        input[(static_cast<size_t>(c) * h + y) * w + x] = (small.at<cv::Vec3b>(y, x)[c] * (1 / 255.0f) - 0.5f) / 0.5f;
    }
    auto seen = detector.run(input, {1, 3, h, w});
    const Mat1f likely(static_cast<int>(seen.shape[2]), static_cast<int>(seen.shape[3]), seen.values.data());
    const int H = likely.rows, W = likely.cols;
    Mat1b mask = likely > 0.3;
    cv::dilate(mask, mask, Mat::ones(2, 2, CV_8U));
    std::vector<std::vector<cv::Point>> contours;
    cv::findContours(mask, contours, cv::RETR_LIST, cv::CHAIN_APPROX_SIMPLE);
    if (contours.size() > 1000) contours.resize(1000);

    std::vector<Box> out;
    for (const auto& contour : contours) {
        const auto [heart, thin] = around(contour);
        if (thin < 3) continue;
        const auto clip = [](float v, int most) { return static_cast<int>(std::clamp(v, 0.0f, static_cast<float>(most))); };
        const auto [x0, x1] = std::minmax({heart[0].x, heart[1].x, heart[2].x, heart[3].x});
        const auto [y0, y1] = std::minmax({heart[0].y, heart[1].y, heart[2].y, heart[3].y});
        const cv::Rect window(cv::Point(clip(std::floor(x0), W - 1), clip(std::floor(y0), H - 1)), cv::Point(clip(std::ceil(x1), W - 1) + 1, clip(std::ceil(y1), H - 1) + 1));
        std::vector<cv::Point> shape;
        for (Point2f p : heart) shape.emplace_back(static_cast<int>(p.x - static_cast<float>(window.x)), static_cast<int>(p.y - static_cast<float>(window.y)));
        Mat1b inside = Mat1b::zeros(window.size());
        cv::fillPoly(inside, std::vector<std::vector<cv::Point>>{shape}, 1);
        // Below the usual 0.5: faint or crowded lines are found too.
        if (cv::mean(likely(window), inside)[0] < 0.3) continue;
        const auto grown = grow(heart);
        if (grown.empty()) continue;
        auto [box, short_side] = around(grown);
        if (short_side < 5) continue;
        for (Point2f& p : box) {
            p.x = std::trunc(std::clamp(std::nearbyint(p.x / static_cast<float>(W) * static_cast<float>(img.cols)), 0.0f, static_cast<float>(img.cols)));
            p.y = std::trunc(std::clamp(std::nearbyint(p.y / static_cast<float>(H) * static_cast<float>(img.rows)), 0.0f, static_cast<float>(img.rows)));
        }
        // The two on the left, then the two on the right, from the top.
        std::stable_sort(box.begin(), box.end(), [](Point2f a, Point2f b) { return a.x < b.x; });
        if (box[1].y < box[0].y) std::swap(box[0], box[1]);
        if (box[3].y < box[2].y) std::swap(box[2], box[3]);
        box = {box[0], box[2], box[3], box[1]};
        for (Point2f& p : box) p = {std::clamp(p.x, 0.0f, img.cols - 1.0f), std::clamp(p.y, 0.0f, img.rows - 1.0f)};
        if (static_cast<int>(cv::norm(box[0] - box[1])) <= 3 || static_cast<int>(cv::norm(box[0] - box[3])) <= 3) continue;
        out.push_back(box);
    }
    // From the top, and from the left the ones at about the same height.
    std::stable_sort(out.begin(), out.end(), [](const Box& a, const Box& b) { return a[0].y < b[0].y; });
    for (size_t from = 0; from < out.size();) {
        size_t to = from + 1;
        while (to < out.size() && out[to][0].y - out[to - 1][0].y < 10) to++;
        std::stable_sort(out.begin() + from, out.begin() + to, [](const Box& a, const Box& b) { return a[0].x < b[0].x; });
        from = to;
    }
    return out;
}

/** How many clockwise quarter turns put the page upright (0-3). */
int upright(const Reader& reader, const Decoder& decoder, const Mat& img, const std::vector<Box>& boxes) {
    std::vector<std::pair<double, double>> sides;
    for (const Box& b : boxes) sides.emplace_back(cv::norm(b[1] - b[0]), cv::norm(b[3] - b[0]));
    std::vector<int> longest(boxes.size());
    std::iota(longest.begin(), longest.end(), 0);
    std::stable_sort(longest.begin(), longest.end(), [&](int a, int b) { return std::max(sides[a].first, sides[a].second) > std::max(sides[b].first, sides[b].second); });
    if (longest.size() > 10) longest.resize(10);
    if (longest.empty()) return 0;
    // Written lines are wide: tall boxes mean that the page lies on its side.
    const bool lying = std::count_if(longest.begin(), longest.end(), [&](int i) { return sides[i].second > sides[i].first; }) > static_cast<double>(longest.size()) / 2;
    if (longest.size() > 2) longest = {longest.begin() + 2, longest.begin() + std::min<size_t>(6, longest.size())};
    std::vector<Mat> strips, turned;
    for (int i : longest) {
        const Box& b = boxes[i];
        const auto [x0, x1] = std::minmax({b[0].x, b[1].x, b[2].x, b[3].x});
        const auto [y0, y1] = std::minmax({b[0].y, b[1].y, b[2].y, b[3].y});
        Mat strip = img(cv::Range(std::max(0, static_cast<int>(y0)), std::min(img.rows, static_cast<int>(y1))), cv::Range(std::max(0, static_cast<int>(x0)), std::min(img.cols, static_cast<int>(x1))));
        if (strip.empty()) continue;
        if (lying) cv::rotate(strip, strip, cv::ROTATE_90_CLOCKWISE);
        strips.push_back(strip.colRange(0, std::min(strip.cols, 8 * strip.rows)).clone());
        turned.emplace_back();
        cv::rotate(strips.back(), turned.back(), cv::ROTATE_180);
    }
    // The right way up they are words. Letters alone are not enough: many are clear upside down too, above all typed ones.
    const size_t half = strips.size();
    strips.insert(strips.end(), turned.begin(), turned.end());
    double sense[2] = {0, 0};
    const auto seen = reader.read(strips);
    for (size_t i = 0; i < seen.size(); i++) sense[i >= half] += decoder.line(seen[i].hand).best();
    return (lying ? 1 : 0) + (sense[1] > sense[0] ? 2 : 0);
}

// --- What is written -----------------------------------------------------------------------------

using Ranked = std::vector<std::pair<int, double>>;  // which, score

double rounded(double value, int digits) {
    char text[64];
    std::snprintf(text, sizeof text, "%.*f", digits, value);
    return std::strtod(text, nullptr);
}

struct Date { int day, month; std::optional<int> year; };

/** The page as the reading that explains it better: a sheet is written by one hand, or typed. */
std::vector<Steps> choose(const std::vector<Read>& lines, const Decoder& decoder) {
    double hand = 0, print = 0;
    for (const Read& line : lines) hand += decoder.line(line.hand).best(), print += decoder.line(line.print).best();
    std::vector<Steps> out;
    for (const Read& line : lines) out.push_back(print > hand ? line.print : line.hand);
    return out;
}

/** The best explanations of one line, or of what is left of it after an exercise. */
struct Row {
    Ranked names, sets;
    std::string head, label, written, text;
    double fit = 0;
    std::optional<double> sets_fit;
    std::vector<std::pair<std::string, double>> tail;
    int loose = 0;
    std::shared_ptr<Row> also;  // another exercise on the same line
    Box box{};                  // left, top, width, height in the first two; the ends of the axis in the others
    bool rule = false;
    std::optional<Date> date;
    cv::Rect view;
};

Ranked best_of(const std::vector<float>& scores, size_t count) {
    std::vector<int> order(scores.size());
    std::iota(order.begin(), order.end(), 0);
    count = std::min(count, order.size());
    std::partial_sort(order.begin(), order.begin() + count, order.end(), [&](int a, int b) { return scores[a] > scores[b] || (scores[a] == scores[b] && a < b); });
    Ranked out;
    for (size_t i = 0; i < count; i++) out.emplace_back(order[i], rounded(scores[order[i]], 1));
    return out;
}

/** start: where the name found begins. */
Row describe(const Steps& steps, const Decoder& decoder, bool first = true, int* start = nullptr) {
    const int n = steps.rows;
    const auto scores = decoder.line(steps);
    Row out;
    out.names = best_of(scores.names, 14);
    out.sets = best_of(scores.sets, 8);
    const auto name = [&](const Row& row) { return decoder.names.entries[row.names[0].first].first; };
    std::vector<Found> path;
    std::optional<Found> at_name, at_sets;
    int c = n;
    const auto place = [&] {
        path = decoder.place(steps, name(out), out.sets[0].second > scores.bare ? decoder.sets.entries[out.sets[0].first].first : "");
        at_name.reset(), at_sets.reset();
        for (const auto& f : path) {
            if (f.kind == "name") at_name = f;
            if (f.kind == "sets") at_sets = f;
        }
        c = at_sets ? at_sets->from : n;
    };
    place();
    // A name that leaves out many letters gives way to one nearly as good that explains them: "ALZ FR" and "ALZ FR DISCO". A
    // letter alone in front is the one of the day.
    const int written = letters(free_text(steps.rowRange(0, c)));
    const auto left = [&](int which) { return std::max(0, written - letters(decoder.names.entries[which].first)); };
    if (left(out.names[0].first) > 3) {
        const auto better = std::find_if(out.names.begin(), out.names.end(), [&](const auto& other) { return other.second > out.names[0].second - 4 && left(other.first) + 3 <= left(out.names[0].first); });
        if (better != out.names.end()) {
            const int which = better->first;
            out.names.erase(better);
            out.names.insert(out.names.begin(), {which, out.names[0].second});
            place();
        }
    }
    const int a = at_name ? at_name->from : 0, b = at_name ? at_name->to : n;
    out.head = free_text(steps.rowRange(0, a));
    out.label = free_text(part_of(steps, a, c));
    out.written = free_text(steps.rowRange(0, c));
    out.fit = rounded(at_name ? at_name->fit : 9.0, 2);
    if (at_sets) out.sets_fit = rounded(at_sets->fit, 2);
    int known = 0;
    for (const auto& f : path) {
        if (f.kind != "tail") continue;
        out.tail.emplace_back(f.shape, rounded(f.fit, 2));
        if (f.fit < 1.2) known += letters(f.shape);
    }
    // Letters after the sets that mean nothing: a part of the notation may have been missed.
    if (at_sets) out.loose = std::max(0, letters(free_text(steps.rowRange(at_sets->to, n))) - known);
    if (start) *start = a;
    // Two columns: letters left out by the best explanation can be another exercise.
    if (first && at_sets && letters(free_text(steps)) - letters(name(out)) - letters(decoder.sets.entries[out.sets[0].first].first) > 4) {
        const auto named = [&](const Row& row, double most) { return row.fit < most && name(row).size() > 3; };
        for (int from : {0, b, at_sets->to}) {
            // It starts at the name found, or at the one after it.
            int cut = a;
            if (from) {
                cut = 0;
                if (n - from > 8) describe(steps.rowRange(from, n), decoder, false, &cut), cut += from;
            }
            if (letters(free_text(steps.rowRange(0, cut))) < 4 || letters(free_text(steps.rowRange(cut, n))) < 4) continue;
            Row one = describe(steps.rowRange(0, cut), decoder, false), two = describe(steps.rowRange(cut, n), decoder, false);
            // The numbers of the first one are often squeezed in between.
            if (named(two, 0.8) && two.sets_fit && *two.sets_fit < 0.8 && named(one, one.sets_fit ? 0.8 : 0.4)) {
                one.also = std::make_shared<Row>(std::move(two));
                return one;
            }
        }
    }
    return out;
}

const Lexicon& dates() {
    static const Lexicon all = [] {
        const auto numbers = [](int last) {
            std::vector<std::string> out;
            for (int n = 1; n <= last; n++) out.push_back(std::to_string(n));
            for (int n = 1; n < 10; n++) out.push_back("0" + std::to_string(n));
            return out;
        };
        std::vector<Entry> out;
        for (const auto& d : numbers(31)) for (const auto& m : numbers(12)) {
            out.emplace_back(d + m, 0.4f);
            for (int y = 20; y < 40; y++) for (const char* century : {"", "20"}) out.emplace_back(d + m + century + std::to_string(y), 0.0f);
        }
        return Lexicon(out);
    }();
    return all;
}

std::optional<Date> read_date(const Steps& steps) {
    const std::string text = free_text(steps);
    if (std::count_if(text.begin(), text.end(), [](char c) { return c >= '0' && c <= '9'; }) < 3 || letters(text) > 3) return {};
    Steps numbers = as_digits(cv::max(steps, -7.0));
    const int n = steps.rows;
    std::vector<float> before = {0.0f};
    for (int t = 0; t < n; t++) {
        float best = steps(t, 0);
        for (char c : std::string(" .-/^,'")) best = std::max(best, steps(t, symbol_of(c)) - 0.2f);
        for (char c : {'I', 'L'}) best = std::max(best, steps(t, symbol_of(c)) - 1.0f);
        numbers(t, 0) = best;
        before.push_back(before.back() + std::max(best, -2.5f));
    }
    const Mat1f score = sweep(numbers, dates(), before);
    float best = 2 * NEVER;
    int which = 0;
    double likeliest = 0;
    for (int k = 0; k < score.cols; k++) {
        float top = 2 * NEVER;
        for (int t = 0; t <= n; t++) top = std::max(top, score(t, k) + before[n] - before[t]);
        if (top > best) best = top, which = k;
    }
    for (int t = 0; t < n; t++) likeliest += *std::max_element(numbers[t], numbers[t] + numbers.cols);
    const std::string& shape = dates().entries[which].first;
    if ((likeliest - best) / static_cast<double>(shape.size()) > 0.7) return {};
    // The same digits can be split in two ways ("111"): the shortest day that leaves a month.
    for (size_t cut : {2, 1}) for (size_t month : {2, 1}) {
        if (shape.size() <= cut) continue;
        const std::string d = shape.substr(0, cut), m = shape.substr(cut, month), y = shape.size() > cut + month ? shape.substr(cut + month) : "";
        const int day = std::stoi(d), number = std::stoi(m);
        if (day >= 1 && day <= 31 && number >= 1 && number <= 12 && (y.empty() || y.size() == 2 || y.size() == 4)) return Date{day, number, y.empty() ? std::nullopt : std::optional(2000 + std::stoi(y) % 100)};
    }
    return {};
}

// --- The answer -----------------------------------------------------------------------------------

std::string number(double value, int digits) {
    char text[64];
    std::snprintf(text, sizeof text, "%.*f", digits, value);
    std::string out = text;
    if (out.find('.') != std::string::npos) {
        out.erase(out.find_last_not_of('0') + 1);
        if (out.back() == '.') out.pop_back();
    }
    return out == "-0" ? "0" : out;
}

std::string quoted(const std::string& text) {
    std::string out = "\"";
    for (char c : text) {
        if (c == '"' || c == '\\') out += '\\';
        out += c;
    }
    return out + '"';
}

template <class List, class Show> std::string listed(const List& list, const Show& show) {
    std::string out = "[";
    for (const auto& item : list) out += (out.size() > 1 ? "," : "") + show(item);
    return out + "]";
}

std::string shown(const Row& row, bool whole = true) {
    const auto ranked = [](const auto& r) { return "[" + std::to_string(r.first) + "," + number(r.second, 1) + "]"; };
    std::string out = "{\"names\":" + listed(row.names, ranked) + ",\"sets\":" + listed(row.sets, ranked) + ",\"head\":" + quoted(row.head) + ",\"label\":" + quoted(row.label)
        + ",\"written\":" + quoted(row.written) + ",\"fit\":" + number(row.fit, 2) + ",\"setsFit\":" + (row.sets_fit ? number(*row.sets_fit, 2) : "null")
        + ",\"tail\":" + listed(row.tail, [](const auto& t) { return "[" + quoted(t.first) + "," + number(t.second, 2) + "]"; }) + ",\"loose\":" + std::to_string(row.loose);
    if (row.also) out += ",\"also\":" + shown(*row.also, false);
    if (!whole) return out + "}";
    const auto pair = [&](int i) { return number(row.box[i].x, 4) + "," + number(row.box[i].y, 4); };
    out += ",\"box\":[" + pair(0) + "," + pair(1) + "],\"ends\":[" + pair(2) + "," + pair(3) + "],\"text\":" + quoted(row.text) + ",\"rule\":" + (row.rule ? "true" : "false") + ",\"date\":";
    out += row.date ? "[" + std::to_string(row.date->day) + "," + std::to_string(row.date->month) + "," + (row.date->year ? std::to_string(*row.date->year) : "null") + "]" : "null";
    return out + ",\"view\":[" + std::to_string(row.view.y) + "," + std::to_string(row.view.width) + "," + std::to_string(row.view.height) + "]}";
}

constexpr double ROW_WIDTH = 1400;  // pixels for the width of the sheet: enough for a phone or a small window

/** The pictures of the lines one under the other; places: where each one is. */
Mat stack(const std::vector<Mat>& pictures, int width, std::vector<cv::Rect>& places) {
    const double k = std::min(1.0, ROW_WIDTH / width);
    std::vector<Mat> rows;
    int top = 0, wide = 1;
    for (const Mat& p : pictures) {
        Mat row;
        cv::resize(p, row, {std::max(1, static_cast<int>(std::nearbyint(p.cols * k))), std::max(1, static_cast<int>(std::nearbyint(p.rows * k)))}, 0, 0, cv::INTER_AREA);
        places.emplace_back(0, top, row.cols, row.rows);
        top += row.rows + 8;
        wide = std::max(wide, row.cols);
        rows.push_back(row);
    }
    Mat whole(std::max(1, top - 8), wide, CV_8UC3, cv::Scalar::all(PAPER));
    for (size_t i = 0; i < rows.size(); i++) rows[i].copyTo(whole(places[i]));
    return whole;
}

Bytes jpeg(const Mat& img, int quality) {
    Bytes out;
    if (!cv::imencode(".jpg", img, out, {cv::IMWRITE_JPEG_QUALITY, quality})) throw std::runtime_error("picture not written");
    return out;
}

/** The lines of an upright page. Places are fractions of the page, those of the rows are pixels. */
std::string read(const Mat& img, const Network& detector, const Reader& reader, const Decoder& decoder, Bytes& rows_file) {
    const int height = img.rows, width = img.cols;
    Ink colour{};
    const Mat pen = pen_only(img, colour);
    const auto words = group(find(detector, pen));
    std::vector<Line> lines;
    for (const auto& boxes : words) lines.push_back(axis(boxes));
    std::vector<Span> spans;
    std::vector<double> ruled;
    std::vector<Steps> steps;
    {
        const Mat1f ink = strokes(pen);
        spans = bands(ink, lines);
        ruled = rules(ink);
        steps = choose(reader.read(strips(pen, lines, spans, 0.16)), decoder);
    }
    std::vector<Row> result;
    for (size_t i = 0; i < lines.size(); i++) {
        const Line& line = lines[i];
        const auto middle = [&](const Line& l, double x) { return l.m * x + l.q; };
        Row row = describe(steps[i], decoder);
        const Box corner = quad(line, spans[i].top, spans[i].bottom);
        const double x0 = std::min(corner[0].x, corner[3].x), x1 = std::max(corner[1].x, corner[2].x);
        const auto [y0, y1] = std::minmax({corner[0].y, corner[1].y, corner[2].y, corner[3].y});
        const auto point = [](double x, double y) { return Point2f(static_cast<float>(x), static_cast<float>(y)); };
        row.box = {point(std::max(0.0, x0 / width), std::max(0.0f, y0 / static_cast<float>(height))), point(std::min(1.0, (x1 - x0) / width), (y1 - y0) / static_cast<float>(height)),
                   point(line.start / width, middle(line, line.start) / height), point(line.end / width, middle(line, line.end) / height)};
        row.text = free_text(steps[i]);
        const double above = i ? middle(lines[i - 1], width / 2.0) : 0, here = middle(line, width / 2.0);
        row.rule = std::any_of(ruled.begin(), ruled.end(), [&](double rule) { return above < rule && rule < here; });
        if (i < 3 && y0 < 0.3 * height) row.date = read_date(steps[i]);
        result.push_back(std::move(row));
    }
    std::vector<cv::Rect> places;
    const Mat rows = stack(pictures(img, pen, lines, spans, words), width, places);
    for (size_t i = 0; i < result.size(); i++) result[i].view = places[i];
    rows_file = jpeg(rows, 85);
    return "\"v\":2,\"ink\":[" + number(colour.a, 2) + "," + number(colour.b, 2) + "," + number(colour.share, 2) + "],\"rows\":[" + std::to_string(rows.cols) + "," + std::to_string(rows.rows)
        + "],\"lines\":" + listed(result, [](const Row& row) { return shown(row); });
}

Decoder vocabulary(const std::string& words) {
    std::vector<Entry> names, sets;
    std::istringstream lines(words);
    for (std::string line; std::getline(lines, line);) {
        const size_t a = line.find('\t'), b = line.find('\t', a + 1);
        if (b == std::string::npos) continue;
        (line[0] == 'N' ? names : sets).emplace_back(line.substr(a + 1, b - a - 1), std::strtof(line.c_str() + b + 1, nullptr));
    }
    if (names.empty() || sets.empty()) throw std::runtime_error("no words to look for");
    return Decoder(std::move(names), std::move(sets));
}

}  // namespace

Reading read_sheet(const Bytes& photo, const Tools& tools, const std::string& words) {
    const Decoder decoder = vocabulary(words);
    Mat img = cv::imdecode(photo, cv::IMREAD_COLOR);
    if (img.empty()) throw std::runtime_error("unreadable image");
    const Network detector(tools.detector);
    const cv::Rect bars = trim_bars(img);
    const bool trimmed = bars.size() != img.size() && keeps(bars, find(detector, img));
    if (trimmed) img = img(bars).clone();
    // Small writing, as in a screenshot, is found better when enlarged.
    const double zoom = std::min(1.6, std::max(1.0, 2200.0 / std::max(img.rows, img.cols)));
    if (zoom != 1) cv::resize(img, img, {}, zoom, zoom, cv::INTER_CUBIC);
    const Reader reader(tools.body, tools.hand);
    auto boxes = find(detector, img);
    const int turns = upright(reader, decoder, img, boxes);
    if (turns) {
        cv::rotate(img, img, turns == 1 ? cv::ROTATE_90_CLOCKWISE : turns == 2 ? cv::ROTATE_180 : cv::ROTATE_90_COUNTERCLOCKWISE);
        boxes = find(detector, img);
    }
    const auto paper = boxes.empty() ? std::nullopt : find_sheet(img, boxes);
    if (paper) img = straighten(img, *paper, boxes);
    Reading out;
    if (trimmed || turns || paper) {
        Mat kept;
        cv::resize(img, kept, {}, 1 / zoom, 1 / zoom, cv::INTER_AREA);
        out.sheet = jpeg(kept, 92);
    }
    out.json = std::string("{\"cut\":") + (out.sheet.empty() ? "false" : "true") + "," + read(img, detector, reader, decoder, out.rows) + "}";
    return out;
}
