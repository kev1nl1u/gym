#include "page.hpp"

#include <algorithm>
#include <cmath>
#include <functional>
#include <numeric>

#include <opencv2/geometry.hpp>
#include <opencv2/imgproc.hpp>

namespace {

using cv::Mat;
using cv::Mat1b;
using cv::Mat1f;
using cv::Mat1i;
using cv::Point2f;
using cv::Vec3b;
using cv::Vec3f;

Mat square(int size) { return Mat::ones(size, size, CV_8U); }
double dot(Point2f a, Point2f b) { return static_cast<double>(a.x) * b.x + static_cast<double>(a.y) * b.y; }
float low(const Box& b, float Point2f::*side) { return std::min({b[0].*side, b[1].*side, b[2].*side, b[3].*side}); }
float high(const Box& b, float Point2f::*side) { return std::max({b[0].*side, b[1].*side, b[2].*side, b[3].*side}); }

template <class T> double median(std::vector<T> list) {
    const size_t half = list.size() / 2;
    std::nth_element(list.begin(), list.begin() + half, list.end());
    const double upper = list[half];
    return list.size() % 2 ? upper : (upper + *std::max_element(list.begin(), list.begin() + half)) / 2.0;
}

/** Between the two values nearest to that place, as numpy does. */
template <class T> double percentile(std::vector<T> list, double share) {
    const double at = share / 100 * static_cast<double>(list.size() - 1);
    const size_t under = static_cast<size_t>(at);
    std::nth_element(list.begin(), list.begin() + under, list.end());
    const double a = list[under];
    if (under + 1 >= list.size()) return a;
    const double b = *std::min_element(list.begin() + under + 1, list.end());
    return a + (b - a) * (at - static_cast<double>(under));
}

}  // namespace

// --- The sheet ------------------------------------------------------------------------

// The longest stretch of rows, then of columns, that are not the flat colour of the screen. Clock, captions and buttons do not
// count; a page that is flat all over is left as it is. The colour of a screen is exactly the same everywhere, the white of a
// sheet never is.
cv::Rect trim_bars(const Mat& whole) {
    const int k = std::max(1, static_cast<int>(std::nearbyint(std::max(whole.rows, whole.cols) / 800.0)));
    Mat img((whole.rows + k - 1) / k, (whole.cols + k - 1) / k, CV_8UC3);
    for (int y = 0; y < img.rows; y++) for (int x = 0; x < img.cols; x++) img.at<Vec3b>(y, x) = whole.at<Vec3b>(y * k, x * k);
    int box[4] = {0, 0, img.cols, img.rows};  // left, top, right, bottom
    for (int turn = 0; turn < 2; turn++) {
        for (int axis : {1, 0}) {
            const Mat view = img(cv::Range(box[1], box[3]), cv::Range(box[0], box[2]));
            const int count = axis ? view.rows : view.cols, across = axis ? view.cols : view.rows;
            const auto pixel = [&](int i, int j) { return axis ? view.at<Vec3b>(i, j) : view.at<Vec3b>(j, i); };
            Mat1b keep(count, 1, static_cast<uchar>(1));
            for (int edge : {0, count - 1}) {
                double colour[3];
                for (int c = 0; c < 3; c++) {
                    std::vector<int> line;
                    for (int j = 0; j < across; j++) line.push_back(pixel(edge, j)[c]);
                    colour[c] = median(line);
                }
                for (int i = 0; i < count; i++) {
                    int flat = 0;
                    for (int j = 0; j < across; j++) {
                        const Vec3b p = pixel(i, j);
                        flat += std::abs(p[0] - colour[0]) < 2 && std::abs(p[1] - colour[1]) < 2 && std::abs(p[2] - colour[2]) < 2;
                    }
                    if (static_cast<double>(flat) / across >= 0.65) keep(i) = 0;
                }
            }
            // Close the short gaps, then take the longest stretch.
            const int gap = std::max(3, count / 40) | 1;
            cv::morphologyEx(keep, keep, cv::MORPH_CLOSE, Mat::ones(gap, 1, CV_8U));
            int start = 0, stop = 0;
            for (int i = 0; i < count;) {
                int j = i;
                while (j < count && keep(j) == keep(i)) j++;
                if (keep(i) && j - i > stop - start) start = i, stop = j;
                i = j;
            }
            if (stop - start >= count * 0.25) {
                box[axis + 2] = box[axis] + stop;
                box[axis] += start;
            }
        }
    }
    // A cut stays a pixel inside the photo, an untouched side is the whole side.
    const int left = box[0] ? box[0] * k + k : 0, top = box[1] ? box[1] * k + k : 0;
    const int right = box[2] == img.cols ? whole.cols : (box[2] - 1) * k, bottom = box[3] == img.rows ? whole.rows : (box[3] - 1) * k;
    if (right <= left || bottom <= top) return {0, 0, whole.cols, whole.rows};
    return {left, top, right - left, bottom - top};
}

// The clock and the buttons of a phone are small; the white between two lines of a sheet can look like a bar too, and cost half of it.
bool keeps(const cv::Rect& cut, const std::vector<Box>& texts) {
    double out = 0, all = 0;
    for (const Box& b : texts) {
        const Point2f centre = middle_of(b);
        const double area = static_cast<double>(high(b, &Point2f::x) - low(b, &Point2f::x)) * (high(b, &Point2f::y) - low(b, &Point2f::y));
        all += area;
        if (centre.x < cut.x || centre.y < cut.y || centre.x > cut.br().x || centre.y > cut.br().y) out += area;
    }
    return texts.empty() || out < 0.06 * all;
}

namespace {

/** The four corners of a shape that is nearly a rectangle, clockwise from the top left. */
std::optional<Box> corners(const std::vector<cv::Point>& contour) {
    std::vector<cv::Point> hull, four;
    cv::convexHull(contour, hull);
    const double area = cv::contourArea(hull), length = cv::arcLength(hull, true);
    if (cv::contourArea(contour) < 0.9 * area) return {};
    for (int i = 0; i < 18; i++) {
        cv::approxPolyDP(hull, four, (0.01 + 0.005 * i) * length, true);
        if (four.size() <= 4) break;
    }
    if (four.size() != 4) return {};
    const double share = cv::contourArea(four) / area;
    if (!(share > 0.93 && share < 1.07)) return {};
    const auto first = [&](const std::function<int(cv::Point)>& value) { return Point2f(*std::min_element(four.begin(), four.end(), [&](auto a, auto b) { return value(a) < value(b); })); };
    const Box p = {first([](cv::Point a) { return a.x + a.y; }), first([](cv::Point a) { return a.y - a.x; }), first([](cv::Point a) { return -a.x - a.y; }), first([](cv::Point a) { return a.x - a.y; })};
    for (int i = 0; i < 4; i++) {
        const Point2f a = p[(i + 3) % 4] - p[i], b = p[(i + 1) % 4] - p[i];
        if (std::abs(dot(a, b)) > 0.27 * cv::norm(a) * cv::norm(b)) return {};  // not between 75 and 105 degrees
    }
    return p;
}

}  // namespace

std::optional<Box> find_sheet(const Mat& img, const std::vector<Box>& texts) {
    const double k = 700.0 / std::max(img.rows, img.cols);
    Mat small, lab;
    cv::resize(img, small, {}, k, k, cv::INTER_AREA);
    const int H = small.rows, W = small.cols;
    cv::cvtColor(small, lab, cv::COLOR_BGR2Lab);
    // Paper is light and has little colour. The writing is filled before looking for the edge.
    Mat1b paper(H, W);
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
        const Vec3b p = lab.at<Vec3b>(y, x);
        paper(y, x) = static_cast<uchar>(std::clamp(p[0] - 1.2f * std::hypot(p[1] - 128.0f, p[2] - 128.0f), 0.0f, 255.0f));
    }
    cv::morphologyEx(paper, paper, cv::MORPH_CLOSE, square(17));
    cv::GaussianBlur(paper, paper, {}, 1.5);

    const auto light = [&](cv::Point2d p) { return static_cast<double>(paper(static_cast<int>(std::clamp(p.y, 0.0, H - 1.0)), static_cast<int>(std::clamp(p.x, 0.0, W - 1.0)))); };
    using Edge = std::pair<int, double>;  // sides in sight, weakest step from paper to background; the edge of the photo is not a side
    const auto contrast = [&](const Box& p) {
        const Point2f centre = middle_of(p);
        Edge out = {0, 255.0};
        for (int i = 0; i < 4; i++) {
            const cv::Point2d a = p[i], b = p[(i + 1) % 4], along = b - a;
            cv::Point2d normal = cv::Point2d(along.y, -along.x) / (cv::norm(along) + 1e-6);
            if (normal.dot(a - cv::Point2d(centre)) < 0) normal = -normal;
            std::vector<double> steps;
            for (int n = 0; n < 40; n++) {
                const cv::Point2d at = a + (0.08 + 0.84 * n / 39) * along, outside = at + 9 * normal, inside = at - 9 * normal;
                if (outside.x >= 0 && outside.x < W && outside.y >= 0 && outside.y < H) steps.push_back(light(inside) - light(outside));
            }
            if (steps.size() < 20) continue;
            out.first++;
            out.second = std::min(out.second, percentile(steps, 25));
        }
        return out;
    };

    std::optional<Box> best;
    Edge best_edge = {0, 0.0};
    for (int level = 24; level < 232; level += 6) {
        Mat1b mask = (paper > level) / 255;
        cv::morphologyEx(mask, mask, cv::MORPH_OPEN, square(9));
        std::vector<std::vector<cv::Point>> found;
        cv::findContours(mask, found, cv::RETR_EXTERNAL, cv::CHAIN_APPROX_SIMPLE);
        const auto big = std::max_element(found.begin(), found.end(), [](const auto& a, const auto& b) { return cv::contourArea(a) < cv::contourArea(b); });
        if (big == found.end() || cv::contourArea(*big) < 0.2 * H * W) continue;
        const auto p = corners(*big);
        if (!p) continue;
        // The clock or a button of the phone may stay out, a line of the sheet may not.
        const std::vector<Point2f> shape(p->begin(), p->end());
        const auto inside = std::count_if(texts.begin(), texts.end(), [&](const Box& b) { return cv::pointPolygonTest(shape, middle_of(b) * k, false) >= 0; });
        if (!texts.empty() && static_cast<double>(inside) / static_cast<double>(texts.size()) < 0.94) continue;
        // The more sides are really seen, the surer the edge; then the sharper the better.
        const Edge edge = contrast(*p);
        if (edge.first && edge.second >= 14 && edge > best_edge) best = p, best_edge = edge;
    }
    if (best) for (Point2f& c : *best) c = cv::Point2d(c) / k;
    return best;
}

Mat straighten(const Mat& img, const Box& p, std::vector<Box>& boxes) {
    const int width = static_cast<int>(std::max(cv::norm(p[1] - p[0]), cv::norm(p[2] - p[3]))), height = static_cast<int>(std::max(cv::norm(p[3] - p[0]), cv::norm(p[2] - p[1])));
    const Point2f flat[4] = {{0, 0}, {static_cast<float>(width), 0}, {static_cast<float>(width), static_cast<float>(height)}, {0, static_cast<float>(height)}};
    const Mat turn = cv::getPerspectiveTransform(p.data(), flat);
    // The clock or a button of the phone stay out with the background.
    std::vector<Box> kept;
    Point2f least(1e9f, 1e9f), most(-1e9f, -1e9f);
    for (const Box& b : boxes) {
        std::vector<Point2f> moved;
        cv::perspectiveTransform(std::vector<Point2f>(b.begin(), b.end()), moved, turn);
        const Box now = {moved[0], moved[1], moved[2], moved[3]};
        const Point2f c = middle_of(now);
        if (!(c.x > 0 && c.y > 0 && c.x < width && c.y < height)) continue;
        kept.push_back(now);
        least = {std::min(least.x, low(now, &Point2f::x)), std::min(least.y, low(now, &Point2f::y))};
        most = {std::max(most.x, high(now, &Point2f::x)), std::max(most.y, high(now, &Point2f::y))};
    }
    // A worn corner must not cost the last digit of a word written up to the edge.
    double left = -4, top = -4, right = width + 4, bottom = height + 4;
    if (!kept.empty()) {
        left = std::clamp(least.x - 6.0, std::min(-0.04 * width, -4.0), -4.0);
        top = std::clamp(least.y - 6.0, std::min(-0.04 * height, -4.0), -4.0);
        right = std::clamp(most.x + 6.0, width + 4.0, std::max(1.04 * width, width + 4.0));
        bottom = std::clamp(most.y + 6.0, height + 4.0, std::max(1.04 * height, height + 4.0));
    }
    const cv::Matx33d shift(1, 0, -left, 0, 1, -top, 0, 0, 1);
    Mat out;
    cv::warpPerspective(img, out, Mat(shift) * turn, {static_cast<int>(right - left), static_cast<int>(bottom - top)}, cv::INTER_CUBIC, cv::BORDER_REPLICATE);
    for (Box& b : kept) for (Point2f& c : b) c -= Point2f(static_cast<float>(left), static_cast<float>(top));
    boxes = kept;
    return out;
}

// --- Pen and pencil -----------------------------------------------------------------------

// The trainer writes in pen, the owner notes the weights in pencil, often on top of it.
Mat pen_only(const Mat& img, Ink& ink) {
    Mat bytes, small;
    cv::cvtColor(img, bytes, cv::COLOR_BGR2Lab);
    Mat lab;
    bytes.convertTo(lab, CV_32F);
    cv::resize(lab, small, {}, 0.25, 0.25, cv::INTER_AREA);
    const int size = std::max(31, static_cast<int>(std::min(img.rows, img.cols) / 40.0) | 1);
    std::vector<Mat> channels(3);
    for (int c = 0; c < 3; c++) {
        // Without the rounding of convertTo: the value of a byte is what is before the point.
        Mat1b one(small.rows, small.cols);
        for (int y = 0; y < small.rows; y++) for (int x = 0; x < small.cols; x++) one(y, x) = static_cast<uchar>(small.at<Vec3f>(y, x)[c]);
        cv::medianBlur(one, channels[c], size);
    }
    Mat paper;
    cv::merge(channels, paper);
    paper.convertTo(paper, CV_32F);
    cv::resize(paper, paper, img.size());

    Mat1f dark(img.size()), colour(img.size());
    double a = 0, b = 0;
    int64_t written = 0, coloured = 0;
    for (int y = 0; y < img.rows; y++) for (int x = 0; x < img.cols; x++) {
        const Vec3f p = paper.at<Vec3f>(y, x), l = lab.at<Vec3f>(y, x);
        dark(y, x) = std::max(p[0] - l[0], 0.0f);
        if (dark(y, x) <= 35) continue;
        written++;
        if (std::hypot(l[1] - p[1], l[2] - p[2]) <= 9) continue;
        coloured++;
        a += l[1] - p[1];
        b += l[2] - p[2];
    }
    const double share = static_cast<double>(coloured) / static_cast<double>(std::max<int64_t>(1, written));
    ink = share > 0.1 ? Ink{a / static_cast<double>(coloured), b / static_cast<double>(coloured), share} : Ink{0, 0, share};
    if (share < 0.25) return img;
    const double length = std::hypot(a, b);
    const float hue[2] = {static_cast<float>(a / length), static_cast<float>(b / length)};
    for (int y = 0; y < img.rows; y++) for (int x = 0; x < img.cols; x++) {
        const Vec3f p = paper.at<Vec3f>(y, x), l = lab.at<Vec3f>(y, x);
        colour(y, x) = (l[1] - p[1]) * hue[0] + (l[2] - p[2]) * hue[1];
    }
    // Colour for each unit of dark: about 0 for pencil and print, 0.15 to 0.4 for a pen. JPEG keeps colour at half the size, so
    // both are averaged over a few pixels.
    Mat1f mean_colour, mean_dark;
    cv::GaussianBlur(colour, mean_colour, {}, 2.2);
    cv::GaussianBlur(dark, mean_dark, {}, 2.2);
    for (int y = 0; y < img.rows; y++) for (int x = 0; x < img.cols; x++) {
        const bool pencil = dark(y, x) > 3 && mean_colour(y, x) / (mean_dark(y, x) + 1.5f) <= 0.10f;
        const Vec3f v = pencil ? paper.at<Vec3f>(y, x) : lab.at<Vec3f>(y, x);
        bytes.at<Vec3b>(y, x) = Vec3b(static_cast<uchar>(std::clamp(v[0], 0.0f, 255.0f)), static_cast<uchar>(std::clamp(v[1], 0.0f, 255.0f)), static_cast<uchar>(std::clamp(v[2], 0.0f, 255.0f)));
    }
    Mat out;
    cv::cvtColor(bytes, out, cv::COLOR_Lab2BGR);
    return out;
}

// Not the background around the sheet, nor shadows.
Mat1f strokes(const Mat& img) {
    Mat1b grey, ink;
    cv::cvtColor(img, grey, cv::COLOR_BGR2GRAY);
    cv::morphologyEx(grey, ink, cv::MORPH_BLACKHAT, cv::getStructuringElement(cv::MORPH_ELLIPSE, {31, 31}));
    const int h = grey.rows, w = grey.cols;
    Mat1i label, box;
    Mat centre;
    const int count = cv::connectedComponentsWithStats((ink > 18) / 255, label, box, centre);
    std::vector<char> edge(count, 0);
    for (int i = 1; i < count; i++) {
        const int x = box(i, 0), y = box(i, 1), bw = box(i, 2), bh = box(i, 3);
        edge[i] = (x < 3 || y < 3 || x + bw > w - 3 || y + bh > h - 3) && std::max(bw, bh) > 0.05 * w;
    }
    Mat1f out(h, w);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) out(y, x) = edge[label(y, x)] ? 0.0f : ink(y, x);
    return out;
}

// --- Lines ------------------------------------------------------------------------------------

namespace {

/** Tilt of the written lines: the one that piles the boxes up on the fewest heights. */
double slope(const std::vector<Box>& boxes, const std::vector<float>& heights) {
    const double typical = median(heights);
    std::vector<cv::Point2d> points;
    for (const Box& b : boxes) {
        const cv::Point2d left = (b[0] + b[3]) / 2, right = (b[1] + b[2]) / 2;
        const int n = std::max(2, static_cast<int>(cv::norm(right - left) / (typical / 2))) + 1;
        for (int i = 0; i < n; i++) points.push_back(left + (right - left) * (static_cast<double>(i) / (n - 1)));
    }
    std::pair<double, double> best = {0, 0.0};
    for (int i = 0; i < 37; i++) {
        const double tilt = -0.09 + 0.005 * i;
        std::vector<double> y;
        for (const auto& p : points) y.push_back(p.y - tilt * p.x);
        const double least = *std::min_element(y.begin(), y.end());
        std::vector<double> pile;
        for (double v : y) {
            const size_t at = static_cast<size_t>(std::nearbyint((v - least) / (typical / 5)));
            if (pile.size() <= at) pile.resize(at + 1, 0);
            pile[at]++;
        }
        double sum = 0;
        const auto of = [&](int64_t at) { return at >= 0 && at < static_cast<int64_t>(pile.size()) ? pile[at] : 0.0; };
        for (int64_t at = -1; at <= static_cast<int64_t>(pile.size()); at++) sum += std::pow(0.5 * of(at - 1) + of(at) + 0.5 * of(at + 1), 2);
        best = std::max(best, {sum * (1 - std::abs(tilt) * 0.3), tilt});
    }
    return best.second;
}

}  // namespace

// Every box is tied to the one that follows it at the same height.
std::vector<std::vector<Box>> group(std::vector<Box> all) {
    std::vector<double> area;
    std::vector<std::vector<Point2f>> shapes;
    for (const Box& b : all) shapes.emplace_back(b.begin(), b.end()), area.push_back(cv::contourArea(shapes.back()));
    // The same writing can be found twice, alone and with what is next to it.
    std::vector<Box> boxes;
    for (size_t i = 0; i < all.size(); i++) {
        bool twice = false;
        for (size_t j = 0; j < all.size() && !twice; j++) {
            if (j == i || !(std::pair(area[i], i) < std::pair(area[j], j))) continue;
            std::vector<Point2f> shared;
            twice = cv::intersectConvexConvex(shapes[i], shapes[j], shared) > 0.7 * area[i];
        }
        if (!twice) boxes.push_back(all[i]);
    }
    const int n = static_cast<int>(boxes.size());
    if (!n) return {};
    std::vector<float> width, height, wide;
    for (const Box& b : boxes) {
        width.push_back(static_cast<float>(cv::norm(b[1] - b[0])));
        height.push_back(static_cast<float>(cv::norm(b[3] - b[0])));
        if (width.back() > 2.5f * height.back()) wide.push_back(height.back());
    }
    const double typical = median(wide.empty() ? height : wide), tilt = slope(boxes, height);
    std::vector<double> x0(n), x1(n), left(n), right(n);
    std::vector<Point2f> centre(n);
    std::vector<char> tall(n);
    for (int i = 0; i < n; i++) {
        const Box& b = boxes[i];
        x0[i] = low(b, &Point2f::x), x1[i] = high(b, &Point2f::x), centre[i] = middle_of(b), tall[i] = height[i] > 1.35 * typical;
        // Height of the two ends of every box, on its own middle line when it is long enough to have one.
        double rise = (b[1].y + b[2].y - b[0].y - b[3].y) / std::max(1.0f, b[1].x + b[2].x - b[0].x - b[3].x);
        rise = width[i] > 4 * height[i] ? std::clamp(rise, tilt - 0.03, tilt + 0.03) : tilt;
        left[i] = centre[i].y - rise * (centre[i].x - x0[i]), right[i] = centre[i].y + rise * (x1[i] - centre[i].x);
    }
    std::vector<int> after(n, -1), before(n, -1);
    const auto tie = [&](bool also_tall, double limit) {
        std::vector<std::tuple<double, int, int>> pairs;
        for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) {
            if (i == j || centre[j].x <= centre[i].x || (!also_tall && (tall[i] || tall[j]))) continue;
            const double over = x1[i] - x0[j];
            if (over > 0.45 * std::min(width[i], width[j]) && over > 0.4 * typical) continue;
            const double step = std::abs(left[j] - (right[i] + tilt * (x0[j] - x1[i]))) / typical;
            if (step < limit) pairs.emplace_back(step + 0.012 * std::max(0.0, x0[j] - x1[i]) / typical, i, j);
        }
        std::sort(pairs.begin(), pairs.end());
        for (const auto& [_, i, j] : pairs) {
            if (after[i] >= 0 || before[j] >= 0) continue;
            int end = j;  // never a loop
            while (after[end] >= 0) end = after[end];
            if (end != i) after[i] = j, before[j] = i;
        }
    };
    tie(false, 0.55);
    tie(true, 0.8);  // a brace is as high as two lines: last
    std::vector<std::pair<double, std::vector<Box>>> lines;
    for (int i = 0; i < n; i++) {
        if (before[i] >= 0) continue;
        double sum = 0, weight = 0;
        std::vector<Box> line;
        for (int k = i; k >= 0; k = after[k]) {
            line.push_back(boxes[k]);
            sum += (centre[k].y - tilt * centre[k].x) * width[k], weight += width[k];
        }
        lines.emplace_back(sum / weight, line);
    }
    std::stable_sort(lines.begin(), lines.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
    std::vector<std::vector<Box>> out;
    for (auto& line : lines) out.push_back(std::move(line.second));
    return out;
}

std::vector<double> rules(const Mat1f& whole) {
    const double k = 0.5, share = 0.19;
    Mat small;
    cv::resize(whole, small, {}, k, k, cv::INTER_AREA);
    const Mat1b ink = small > 12;  // 0 or 255
    const int h = ink.rows, w = ink.cols, far = static_cast<int>(0.011 * w);
    std::vector<cv::Vec4i> found;
    cv::HoughLinesP(ink, found, 1, CV_PI / 720, static_cast<int>(0.055 * w), static_cast<int>(share * w), static_cast<int>(0.02 * w));
    std::stable_sort(found.begin(), found.end(), [](const auto& a, const auto& b) { return std::abs(a[2] - a[0]) > std::abs(b[2] - b[0]); });
    std::vector<double> out;
    for (cv::Vec4i l : found) {
        if (l[2] < l[0]) std::swap(l[0], l[2]), std::swap(l[1], l[3]);
        const int x0 = l[0], y0 = l[1], x1 = l[2], y1 = l[3];
        if (x1 - x0 < share * w || std::abs(y1 - y0) > 0.12 * (x1 - x0)) continue;
        const auto covered = [&](int from, int to) {
            int on = 0;
            for (int x = x0; x <= x1; x++) {
                const double y = y0 + static_cast<double>(y1 - y0) * (x - x0) / (x1 - x0);
                for (int d = from; d < to; d++) if (ink(std::clamp(static_cast<int>(y + d), 0, h - 1), x)) { on++; break; }
            }
            return static_cast<double>(on) / (x1 - x0 + 1);
        };
        // An underlined word has letters right above; the next day starts a little below.
        if (covered(-3, 4) < 0.9 || covered(-3 * far, -far) > 0.15 || covered(-7, -3) > 0.15 || covered(4, 8) > 0.3) continue;
        const double middle = (y0 + y1) / 2.0 / k;
        if (std::all_of(out.begin(), out.end(), [&](double other) { return std::abs(middle - other) > 0.03 * w / k; })) out.push_back(middle);
    }
    std::sort(out.begin(), out.end());
    return out;
}

Line axis(const std::vector<Box>& boxes) {
    std::vector<double> x, y, weight;
    double total = 0, height = 0, start = 1e9, end = -1e9;
    for (const Box& b : boxes) {
        const Point2f c = middle_of(b);
        x.push_back(c.x), y.push_back(c.y), weight.push_back(cv::norm(b[1] - b[0]));
        total += weight.back(), height += weight.back() * cv::norm(b[3] - b[0]);
        start = std::min<double>(start, low(b, &Point2f::x)), end = std::max<double>(end, high(b, &Point2f::x));
    }
    height /= total;
    const auto [least, most] = std::minmax_element(x.begin(), x.end());
    double m, q;
    if (boxes.size() > 1 && *most - *least > 2 * height) {
        // The straight line nearest to the middles of the boxes, the long ones counting more.
        double mx = 0, my = 0, xx = 0, xy = 0;
        for (size_t i = 0; i < x.size(); i++) mx += weight[i] * x[i] / total, my += weight[i] * y[i] / total;
        for (size_t i = 0; i < x.size(); i++) xx += weight[i] * (x[i] - mx) * (x[i] - mx), xy += weight[i] * (x[i] - mx) * (y[i] - my);
        m = xy / xx, q = my - m * mx;
    } else {
        const size_t longest = std::max_element(weight.begin(), weight.end()) - weight.begin();
        const Point2f along = boxes[longest][1] - boxes[longest][0];
        m = along.y / std::max(1.0f, along.x), q = y[longest] - m * x[longest];
    }
    return {m, q, height, start, end};
}

Box quad(const Line& line, double top, double bottom) {
    const double length = std::hypot(line.m, 1);
    const cv::Point2d down(-line.m / length, 1 / length);
    const double start = line.start - 0.15 * line.height, end = line.end + 0.15 * line.height;
    const auto at = [&](double x, double offset) { return Point2f(cv::Point2d(x, line.m * x + line.q) + down * offset); };
    return {at(start, top), at(end, top), at(end, bottom), at(start, bottom)};
}

namespace {

Mat cut(const Mat& img, const Line& line, double top, double bottom, int flags) {
    const Box corner = quad(line, top, bottom);
    const int w = std::max(8, static_cast<int>(cv::norm(corner[1] - corner[0]))), h = std::max(8, static_cast<int>(cv::norm(corner[3] - corner[0])));
    const Point2f flat[4] = {{0, 0}, {static_cast<float>(w), 0}, {static_cast<float>(w), static_cast<float>(h)}, {0, static_cast<float>(h)}};
    Mat out;
    cv::warpPerspective(img, out, cv::getPerspectiveTransform(corner.data(), flat), {w, h}, flags, cv::BORDER_REPLICATE);
    return out;
}

/** Top and bottom of the letters of a line, from its axis: a big "A:" before it must not make the rest small. */
Span extent(const Mat1f& ink, const Line& line, const Line* above, const Line* below) {
    const double middle = (line.start + line.end) / 2, height = line.height;
    const auto room = [&](const Line* other) { return other ? std::abs(other->m * middle + other->q - line.m * middle - line.q) : 9e9; };
    const Mat1f strip = cut(ink, line, -1.05 * height, 1.05 * height, cv::INTER_AREA);
    const double level = std::max(10.0, 0.22 * percentile(std::vector<float>(strip.begin(), strip.end()), 99.5));
    Mat1i label, box;
    Mat centres;
    const int count = cv::connectedComponentsWithStats((strip > level) / 255, label, box, centres, 8);
    const double centre = strip.rows / 2.0;
    // Strokes whose middle is on the line are its letters; the others belong to the lines above and below.
    std::vector<std::pair<double, double>> tops, bottoms;  // where, how much it counts
    for (int i = 1; i < count; i++) {
        const int top = box(i, 1), tall = box(i, 3);
        if (!(std::abs(top + tall / 2.0 - centre) < std::min(0.42 * height, 0.55 * std::min(room(above), room(below))) && tall > 0.16 * height && tall < 1.7 * height && box(i, 4) > 10)) continue;
        const double weight = std::min<double>(box(i, 2), 2.5 * height);
        tops.emplace_back(top, weight), bottoms.emplace_back(top + tall, weight);
    }
    if (tops.empty()) return {-0.5 * height, 0.5 * height};
    const auto part = [&](std::vector<std::pair<double, double>>& values, double share) {
        std::sort(values.begin(), values.end());
        double total = 0, sum = 0;
        for (const auto& v : values) total += v.second;
        for (const auto& v : values) if ((sum += v.second) >= share * total) return v.first - centre;
        return values.back().first - centre;
    };
    return {part(tops, 0.22), part(bottoms, 0.78)};
}

}  // namespace

// None is much smaller or bigger than the others of the sheet.
std::vector<Span> bands(const Mat1f& ink, const std::vector<Line>& lines) {
    std::vector<Span> out;
    std::vector<double> tall;
    for (size_t i = 0; i < lines.size(); i++) {
        out.push_back(extent(ink, lines[i], i ? &lines[i - 1] : nullptr, i + 1 < lines.size() ? &lines[i + 1] : nullptr));
        tall.push_back(std::max(out[i].bottom - out[i].top, 0.42 * lines[i].height));
    }
    const double typical = tall.empty() ? 0 : median(tall);
    for (size_t i = 0; i < out.size(); i++) {
        const double half = std::min(std::max(tall[i], 0.75 * typical), 1.3 * typical) / 2, middle = (out[i].top + out[i].bottom) / 2;
        out[i] = {middle - half, middle + half};
    }
    return out;
}

std::vector<Mat> strips(const Mat& img, const std::vector<Line>& lines, const std::vector<Span>& spans, double margin) {
    std::vector<Mat> out;
    for (size_t i = 0; i < lines.size(); i++) {
        const double room = margin * (spans[i].bottom - spans[i].top);
        out.push_back(cut(img, lines[i], spans[i].top - room, spans[i].bottom + room, cv::INTER_CUBIC));
    }
    return out;
}

// --- The rows as the owner sees them ------------------------------------------------------------

namespace {

/** The separate marks on a page. The first one is the paper. */
struct Marks {
    Mat1i label;
    std::vector<double> x, y, w, h, area;
    std::vector<char> inside;  // on the sheet
    int count = 0;
};

/** Which marks make one number: digits side by side at the same height, with their comma. */
std::vector<int> numbers(const Marks& m, double letters) {
    std::vector<int> group(m.count), order(m.count);
    std::iota(group.begin(), group.end(), 0);
    std::iota(order.begin(), order.end(), 0);
    // Dust is not worth the time.
    std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return m.area[a] > m.area[b]; });
    order.resize(std::min<size_t>(order.size(), 3000));
    order.erase(order.begin());
    order.erase(std::remove_if(order.begin(), order.end(), [&](int i) { return m.area[i] <= 0.01 * letters * letters; }), order.end());
    std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return m.x[a] < m.x[b]; });
    for (size_t n = 0; n < order.size(); n++) {
        const int i = order[n];
        for (size_t k = n + 1; k < order.size(); k++) {
            const int j = order[k];
            if (m.x[j] - m.x[i] - m.w[i] > 0.5 * letters) {
                if (m.x[j] - m.x[i] > 6 * letters) break;
                continue;
            }
            const double shared = std::min(m.y[i] + m.h[i], m.y[j] + m.h[j]) - std::max(m.y[i], m.y[j]);
            if (shared > 0.45 * std::min(m.h[i], m.h[j]) && std::max(m.h[i], m.h[j]) < 2.2 * letters) std::replace(group.begin(), group.end(), int(group[j]), int(group[i]));
        }
    }
    return group;
}

/**
 * For every line, the other one it is a piece of, or -1: a few signs found alone in a gap of the line beside them, like the
 * repetitions between a name and a brace.
 */
std::vector<int> pieces(const std::vector<Line>& lines, const std::vector<std::vector<Box>>& words, double letters) {
    const int n = static_cast<int>(lines.size());
    std::vector<int> whole(n, -1);
    for (int i = 0; i < n; i++) {
        const auto [m, q, _, start, end] = lines[i];
        const double at = (start + end) / 2;
        double best = 0.8 * letters;
        if (words[i].size() > 1 || end - start > 7 * letters) continue;
        for (int j : {i - 1, i + 1}) {
            if (j < 0 || j >= n || lines[j].end - lines[j].start <= end - start || !(lines[j].start < at && at < lines[j].end)) continue;
            const double away = std::abs((lines[j].m - m) * at + lines[j].q - q);
            const bool free = std::all_of(words[j].begin(), words[j].end(), [&, start = start, end = end](const Box& b) {
                return std::min<double>(end, high(b, &Point2f::x)) - std::max<double>(start, low(b, &Point2f::x)) < 0.5 * letters;
            });
            if (free && away < best) whole[i] = j, best = away;
        }
    }
    return whole;
}

Mat1b spread(const Mat1b& mask, int size) {
    Mat1b out;
    cv::dilate(mask, out, square(size));
    return out;
}

}  // namespace

// All that is written there, from the first letter to the last number noted beside it or above it, straight, on even light,
// without the lines around it. pen: the page without the pencil; words: the text boxes of every line.
std::vector<Mat> pictures(const Mat& img, const Mat& pen, const std::vector<Line>& lines, const std::vector<Span>& spans, const std::vector<std::vector<Box>>& words) {
    if (lines.empty()) return {};
    const int h = img.rows, w = img.cols, n = static_cast<int>(lines.size());
    std::vector<double> tall_lines;
    for (const Span& s : spans) tall_lines.push_back(s.bottom - s.top);
    const double letters = median(tall_lines);
    Mat small, paper, wide_paper;
    cv::resize(img, small, {}, 0.25, 0.25, cv::INTER_AREA);
    cv::medianBlur(small, paper, std::max(31, static_cast<int>(std::min(h, w) / 40.0) | 1));
    Mat1b light;
    cv::cvtColor(paper, light, cv::COLOR_BGR2GRAY);
    // What is around the sheet is darker than it, or has another light.
    const double usual = median(std::vector<uchar>(light.begin(), light.end()));
    Mat1b sheet;
    cv::resize(Mat1b((light > 0.72 * usual) / 255), sheet, {w, h}, 0, 0, cv::INTER_NEAREST);
    cv::resize(paper, wide_paper, {w, h});
    const Mat1f ink = strokes(img);
    const bool pencil = pen.data != img.data;
    const Mat1b inked = Mat1b((strokes(pen) > 18) / 255);
    Mat1b noted = Mat1b::zeros(h, w);
    if (pencil) {
        const Mat1b near = spread(inked, 5);
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) noted(y, x) = ink(y, x) > 14 && !near(y, x);
    }
    const auto height_at = [&](int i, double x) { return lines[i].m * x + lines[i].q + (spans[i].top + spans[i].bottom) / 2; };
    // The edge of the sheet and what is beyond it are not writing.
    const int border = static_cast<int>(0.012 * w);
    if (border) sheet.colRange(0, border) = 0, sheet.colRange(w - border, w) = 0;
    Mat1b middle_of_sheet;
    cv::erode(sheet, middle_of_sheet, Mat::ones(1, std::max(3, static_cast<int>(0.8 * letters)), CV_8U));

    const auto marks = [&](const Mat1b& mask) {
        Marks m;
        Mat1i box;
        cv::Mat1d centre;
        m.count = cv::connectedComponentsWithStats(mask, m.label, box, centre);
        for (int i = 0; i < m.count; i++) {
            m.x.push_back(box(i, 0)), m.y.push_back(box(i, 1)), m.w.push_back(box(i, 2)), m.h.push_back(box(i, 3)), m.area.push_back(box(i, 4));
            const auto whole = [](double v, int most) { return std::isnan(v) ? 0 : std::clamp(static_cast<int>(v), 0, most); };
            m.inside.push_back(middle_of_sheet(whole(centre(i, 1), h - 1), whole(centre(i, 0), w - 1)));
        }
        return m;
    };

    // Marks in pen belong to the line whose letters they are as high as: the tail of a 4 reaches the next one. Two letters that
    // touch, one over the other, are of both lines, like a brace.
    const Marks in_pen = marks(inked);
    std::vector<int> owner(in_pen.count);
    std::vector<char> tall(in_pen.count), big(in_pen.count), good(in_pen.count);
    for (int k = 0; k < in_pen.count; k++) {
        const double x = in_pen.x[k], y = in_pen.y[k], bw = in_pen.w[k], bh = in_pen.h[k];
        double best = -1e18, closest = 1e18, first = -1e18, second = -1e18;
        for (int i = 0; i < n; i++) {
            const double centre = height_at(i, x + bw / 2), half = (spans[i].bottom - spans[i].top) / 2;
            const double shared = (std::min(centre + half, y + bh) - std::max(centre - half, y)) / half;
            // Words are between the start and the end of their line; what is outside of all of them, of the closest one.
            const double across = std::max(0.0, std::max(lines[i].start - x - bw / 2, x + bw / 2 - lines[i].end)) / letters;
            const double score = shared - 0.2 * std::abs(centre - y - bh / 2) / letters - 0.5 * std::min(across, 4.0);
            if (score > best) best = score, owner[k] = i;
            closest = std::min(closest, across);
            if (shared > first) second = first, first = shared;
            else second = std::max(second, shared);
        }
        tall[k] = bh > 2.2 * letters || (n > 1 && bh > 1.2 * letters && second > 0.9);
        big[k] = in_pen.area[k] > 0.02 * letters * letters;
        // Within a line it is writing also where the sheet is in the shade.
        const double level = std::abs(height_at(owner[k], x + bw / 2) - y - bh / 2);
        good[k] = big[k] && (in_pen.inside[k] || closest < 1) && (tall[k] || level < 1.1 * letters);
    }
    // Pencil notes, whole numbers: beside a line they are its own; between two, of the one below when they are over its words,
    // otherwise they can be of either.
    const Marks in_pencil = marks(spread(noted, 3));
    const std::vector<int> number = numbers(in_pencil, letters);
    std::vector<double> share(in_pencil.count, 0), middle(in_pencil.count, 0), level(in_pencil.count, 0), size(in_pencil.count, 0);
    for (int k = 0; k < in_pencil.count; k++) {
        const int g = number[k];
        share[g] += in_pencil.area[k];
        middle[g] += in_pencil.area[k] * (in_pencil.x[k] + in_pencil.w[k] / 2);
        level[g] += in_pencil.area[k] * (in_pencil.y[k] + in_pencil.h[k] / 2);
        if (in_pencil.inside[k]) size[g] += std::max(in_pencil.w[k], in_pencil.h[k]);
    }
    std::vector<char> notes(in_pencil.count);
    std::vector<std::vector<char>> reach(n, std::vector<char>(in_pencil.count));
    std::vector<std::vector<double>> up(n, std::vector<double>(in_pencil.count));  // how far they are above the middle of every line
    std::vector<double> across(in_pencil.count);
    for (int k = 0; k < in_pencil.count; k++) {
        const int g = number[k];
        across[k] = middle[g] / std::max(1e-9, share[g]);
        for (int i = 0; i < n; i++) up[i][k] = height_at(i, across[k]) - level[g] / std::max(1e-9, share[g]);
        notes[k] = in_pencil.inside[k] && in_pencil.h[k] < 5 * letters && size[g] > 0.55 * letters;
        for (int i = 0; i < n; i++) {
            const double above = i ? up[i][k] - up[i - 1][k] : 9 * letters, below = i + 1 < n ? up[i + 1][k] - up[i][k] : 9 * letters;
            const bool beyond = across[k] > lines[i].end - 0.5 * letters;
            const double higher = beyond ? 0.72 * above : above - 0.45 * letters, lower = beyond ? 0.72 * below : below - 0.45 * letters;
            reach[i][k] = notes[k] && up[i][k] < std::min(higher, 2.6 * letters) && -up[i][k] < std::min(lower, 1.9 * letters);
        }
    }
    for (int i = 0; i + 1 < n; i++) for (int k = 0; k < in_pencil.count; k++) {
        if (reach[i + 1][k] && up[i][k] < -0.55 * letters && across[k] < lines[i].end - 0.5 * letters) reach[i][k] = 0;
    }

    const std::vector<int> whole = pieces(lines, words, letters);
    std::vector<Mat> out;
    for (int i = 0; i < n; i++) {
        const auto [m, q, _, start, end] = lines[i];
        const auto [top, bottom] = spans[i];
        const std::vector<char>& mine = reach[i];
        std::vector<char> own(in_pen.count, 0), beside(in_pen.count, 0);
        // From the axis of the line: where every mark begins and ends.
        double left = start, right = end, over = top, under = bottom;
        const auto widen = [&, m = m, q = q](const Marks& marks, int k) {
            const double base = m * (marks.x[k] + marks.w[k] / 2) + q;
            left = std::min(left, marks.x[k]), right = std::max(right, marks.x[k] + marks.w[k]);
            over = std::min(over, marks.y[k] - base), under = std::max(under, marks.y[k] + marks.h[k] - base);
        };
        for (int k = 1; k < in_pen.count; k++) {
            if (!good[k]) continue;
            if (!tall[k]) {
                if ((own[k] = owner[k] == i || whole[owner[k]] == i)) widen(in_pen, k);
                continue;
            }
            const double centre = in_pen.x[k] + in_pen.w[k] / 2, base = m * centre + q;
            beside[k] = in_pen.y[k] < base + bottom && in_pen.y[k] + in_pen.h[k] > base + top && centre > start - 2 * letters && centre < end + 2 * letters;
            if (beside[k]) left = std::min(left, in_pen.x[k]), right = std::max(right, in_pen.x[k] + in_pen.w[k]);
        }
        for (int k = 1; k < in_pencil.count; k++) if (mine[k]) widen(in_pencil, k);
        const double margin = 0.3 * letters;
        left = std::max(0.0, left - margin), right = std::min<double>(w, right + margin), over -= margin, under += margin;

        const auto place = [&, m = m, q = q](double x, double offset) { return Point2f(cv::Point2d(x, m * x + q + offset)); };
        const Box corner = {place(left, over), place(right, over), place(right, under), place(left, under)};
        const int x0 = std::max(0, static_cast<int>(std::floor(low(corner, &Point2f::x)))), y0 = std::max(0, static_cast<int>(std::floor(low(corner, &Point2f::y))));
        const int x1 = std::min(w, static_cast<int>(std::ceil(high(corner, &Point2f::x)))), y1 = std::min(h, static_cast<int>(std::ceil(high(corner, &Point2f::y))));
        if (x1 <= x0 || y1 <= y0) { out.emplace_back(8, 8, CV_8UC3, cv::Scalar::all(PAPER)); continue; }
        const cv::Rect window(x0, y0, x1 - x0, y1 - y0);
        Mat1b written(window.size()), others(window.size()), points(window.size());
        for (int y = 0; y < window.height; y++) for (int x = 0; x < window.width; x++) {
            const int a = in_pen.label(y0 + y, x0 + x), b = in_pencil.label(y0 + y, x0 + x);
            const bool here = noted(y0 + y, x0 + x);
            others(y, x) = (a > 0 && big[a] && !own[a] && !beside[a]) || (here && notes[b] && !(b && mine[b]));
            written(y, x) = own[a] || beside[a] || (here && b && mine[b]);
        }
        // Full stops and commas are too small to be told from dust, except beside a word.
        const Mat1b close = spread(written, static_cast<int>(0.9 * letters) | 1), far = spread(others, 5);
        for (int y = 0; y < window.height; y++) for (int x = 0; x < window.width; x++) points(y, x) = written(y, x) || (ink(y0 + y, x0 + x) > 14 && close(y, x) && !far(y, x));
        const Mat1b kept = spread(points, 3);
        Mat1b faint(window.size());
        for (int y = 0; y < window.height; y++) for (int x = 0; x < window.width; x++) faint(y, x) = points(y, x) && noted(y0 + y, x0 + x);
        faint = spread(faint, 3);
        // All the rest is paper.
        Mat row(window.size(), CV_8UC3, cv::Scalar::all(PAPER));
        for (int y = 0; y < window.height; y++) for (int x = 0; x < window.width; x++) {
            if (!kept(y, x)) continue;
            const Vec3b p = img.at<Vec3b>(y0 + y, x0 + x), base = wide_paper.at<Vec3b>(y0 + y, x0 + x);
            // Pencil is faint: a little darker.
            const bool darker = faint(y, x) && !inked(y0 + y, x0 + x);
            for (int c = 0; c < 3; c++) {
                float even = std::clamp(p[c] / std::max(static_cast<float>(base[c]), 1.0f), 0.0f, 1.02f);
                if (darker) even = std::clamp(1 - 1.5f * (1 - even), 0.0f, 1.0f);
                row.at<Vec3b>(y, x)[c] = static_cast<uchar>(std::clamp(even * PAPER, 0.0f, 255.0f));
            }
        }
        const int wide = std::max(8, static_cast<int>(right - left)), high_ = std::max(8, static_cast<int>(under - over));
        const Point2f shift(static_cast<float>(x0), static_cast<float>(y0));
        const Point2f from[4] = {corner[0] - shift, corner[1] - shift, corner[2] - shift, corner[3] - shift};
        const Point2f flat[4] = {{0, 0}, {static_cast<float>(wide), 0}, {static_cast<float>(wide), static_cast<float>(high_)}, {0, static_cast<float>(high_)}};
        Mat straight;
        cv::warpPerspective(row, straight, cv::getPerspectiveTransform(from, flat), {wide, high_}, cv::INTER_AREA, cv::BORDER_REPLICATE);
        out.push_back(straight);
    }
    return out;
}
