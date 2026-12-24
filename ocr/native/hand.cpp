#include "hand.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>
#include <numeric>
#include <stdexcept>

#include <onnxruntime_cxx_api.h>
#include <opencv2/imgproc.hpp>

#include "network.hpp"

namespace {

// The first is "nothing here"; "{" is any brace. The degree sign, of two bytes, is written "^" here.
const std::string SIGNS = std::string("\0", 1) + "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789" + " -.,/+^\"'%*(){";
const int COUNT = static_cast<int>(SIGNS.size());

// Costs, in the same unit as the likelihoods (natural logarithms), for what the vocabulary does not explain.
constexpr float FLOOR = -7.0f;                              // one step can never count more than this
constexpr float HEAD = 1.6f, GAP = 1.8f, TAIL = 1.3f;       // a step with writing before the name, between name and sets, after the sets
constexpr float NO_SETS = 9.0f;                             // a line without sets
constexpr int COLUMN = 7;                                   // steps of nothing between two columns of a table: a letter and a half
constexpr float ALIKE = 1.2f;                               // a digit written like a letter, or the other way round; a small letter if less alike

using Table = std::vector<std::pair<char, const char*>>;
// In a name an "8" is a "B", in the repetitions an "S" is a "5" and sometimes an "8".
const Table DIGITS = {{'5', "S"}, {'0', "OQD"}, {'1', "ILJ"}, {'2', "Z"}, {'8', "Bs"}, {'6', "G"}, {'4', "AGY9"}, {'7', "T"}, {'9', "G4"}, {'S', "5"}, {'O', "0"}, {'I', "1"}};
const Table LETTERS = {{'S', "5"}, {'O', "0"}, {'I', "1L"}, {'L', "1I"}, {'Z', "2"}, {'B', "8"}, {'G', "6"}, {'A', "4"}, {'D', "O0"}, {'T', "7"}};

std::vector<Entry> tail_entries() {
    std::vector<std::string> numbers;
    for (int n = 1; n < 31; n++) numbers.push_back(std::to_string(n));
    for (int n = 35; n < 155; n += 5) numbers.push_back(std::to_string(n));
    for (int n = 160; n < 310; n += 10) numbers.push_back(std::to_string(n));
    for (int n = 2; n < 80; n += 5) numbers.push_back(std::to_string(n) + ",5");
    for (const char* n : {"1,25", "3,75", "6,25", "8,75", "11,25", "13,75", "16,25", "18,75"}) numbers.push_back(n);
    std::vector<Entry> out;
    for (const auto& n : numbers) out.emplace_back(n, n == "1" || n == "2" || n == "3" || n == "12" || n == "23" ? 1.25f : 1.0f);
    for (const char* word : {"KG", "XP", "X", "P", "XLATO", "XBRACCIO", "L", "X3ALT", "X2ALT", "X4ALT", "X2/3ALT", "X3", "X2", "X4", "SCALAPESO", "STESSOCARICO", "CORDA", "PESO", "*", "\"", "("}) out.emplace_back(word, 2.0f);
    // Seconds every repetition is held. So many signs hardly ever come together by chance: they cost less than a word.
    for (int n = 1; n < 6; n++) out.emplace_back("ISO" + std::to_string(n) + "\"", n == 2 ? 0.5f : 1.0f);
    for (const char* join : {"-", "/", "+"}) out.emplace_back(join, 2.5f);
    return out;
}

Steps alike(const Steps& steps, const Table& table) {
    Steps out = steps.clone();
    for (const auto& [symbol, others] : table) {
        const int to = symbol_of(symbol);
        for (const char* other = others; *other; other++) {
            const bool less = *other >= 'a';
            const int from = symbol_of(less ? static_cast<char>(*other - 32) : *other);
            for (int t = 0; t < steps.rows; t++) out(t, to) = std::max(out(t, to), steps(t, from) - ALIKE * (less ? 2 : 1));
        }
    }
    return out;
}

Steps backwards(const Steps& steps) {
    Steps out;
    if (steps.rows) cv::flip(steps, out, 0);
    return out;
}

/** The same steps seen as part of a name and as part of the numbers, and the cost of nothing. */
struct Contexts {
    Steps name, numbers;
    std::vector<float> stroke, nothing;

    explicit Contexts(const Steps& given) {
        const Steps steps = cv::max(given, FLOOR);
        name = alike(steps, LETTERS);
        numbers = alike(steps, DIGITS);
        const int dash = symbol_of('-'), slash = symbol_of('/'), x = symbol_of('X'), comma = symbol_of(',');
        for (int t = 0; t < steps.rows; t++) {
            const float* s = steps[t];
            const auto at = [&](const char* chars) {
                float best = NEVER;
                for (; *chars; chars++) best = std::max(best, s[symbol_of(*chars)]);
                return best;
            };
            // Full stops and spaces come and go: "P. INCL M.P." is PINCLMP.
            const float blank = std::max(s[0], at(" .^\"'") - 0.3f);
            name(t, 0) = std::max(blank, at("-") - 0.5f);
            // Here quotes mean seconds.
            numbers(t, 0) = std::max(s[0], std::max(at(" .^'") - 0.3f, at("\"") - 1.2f));
            numbers(t, dash) = std::max(numbers(t, dash), at("./") - 0.7f);
            numbers(t, slash) = std::max({numbers(t, slash), at("-") - 1.0f, at("1I") - 1.2f});
            numbers(t, x) = std::max(numbers(t, x), at("EK") - 1.5f);
            numbers(t, comma) = std::max(numbers(t, comma), at("."));
            stroke.push_back(std::max(blank, at("-")));
            nothing.push_back(numbers(t, 0));
        }
        // A wide gap among the numbers is a space for sure: "4   8" in the columns of a table (server/lexicon.js).
        for (int t = 0, from = 0; t <= steps.rows; t++) {
            if (t < steps.rows && steps(t, 0) > -0.7f) continue;
            if (t - from >= COLUMN) for (int k = from; k < t; k++) numbers(k, symbol_of(' ')) = numbers(k, 0);
            from = t + 1;
        }
    }
};

/** What it costs to leave the first steps unexplained, for each number of them. */
std::vector<float> total(const std::vector<float>& nothing, float cost) {
    std::vector<float> out = {0.0f};
    for (float n : nothing) out.push_back(out.back() + std::max(n, -cost));
    return out;
}

/** One step of all the chains of a lexicon: `on` a letter, or in the `gap` after it. begin: score of starting a chain here. */
class Chains {
public:
    explicit Chains(const Lexicon& lexicon) : lexicon(lexicon), on(lexicon.symbol.size(), NEVER), gap(on.size(), NEVER), enter(on.size()) {}
    void step(const float* s, float begin) {
        const int n = static_cast<int>(on.size());
        const int* symbol = lexicon.symbol.data();
        for (int i = 1; i < n; i++) enter[i] = std::max(lexicon.twice[i] ? NEVER : on[i - 1], gap[i - 1]);
        for (size_t k = 0; k < lexicon.first.size(); k++) enter[lexicon.first[k]] = begin - lexicon.entries[k].second;
        for (int i = 0; i < n; i++) {
            gap[i] = std::max(gap[i], on[i]) + s[0];
            on[i] = std::max(on[i], enter[i]) + s[symbol[i]];
        }
    }
    float ended(size_t k) const { return std::max(on[lexicon.last[k]], gap[lexicon.last[k]]); }
private:
    const Lexicon& lexicon;
    std::vector<float> on, gap, enter;
};

/** best[t]: the first t steps as any number of entries; other[t]: total cost of leaving them unexplained. */
std::vector<float> repeated(const Steps& steps, const Lexicon& lexicon, const std::vector<float>& other) {
    Chains chains(lexicon);
    std::vector<float> best(steps.rows + 1, 0.0f);
    for (int t = 0; t < steps.rows; t++) {
        chains.step(steps[t], best[t]);
        float top = best[t] + (other[t + 1] - other[t]);
        for (size_t k = 0; k < lexicon.entries.size(); k++) top = std::max(top, chains.ended(k));
        best[t + 1] = top;
    }
    return best;
}

std::vector<int> spell(const std::string& shape) {
    std::vector<int> out;
    for (char c : shape) if (const int s = symbol_of(c); s >= 0) out.push_back(s);
    return out;
}

/** Score of a chain that fills all the steps. */
double filled(const Steps& steps, const std::string& shape) {
    const auto symbol = spell(shape);
    const int n = static_cast<int>(symbol.size());
    std::vector<double> on(n, NEVER), gap(n, NEVER), enter(n);
    for (int t = 0; t < steps.rows; t++) {
        for (int i = 0; i < n; i++) enter[i] = i ? std::max(symbol[i] == symbol[i - 1] ? static_cast<double>(NEVER) : on[i - 1], gap[i - 1]) : t ? NEVER : 0.0;
        for (int i = 0; i < n; i++) {
            gap[i] = std::max(gap[i], on[i]) + steps(t, 0);
            on[i] = std::max(on[i], enter[i]) + steps(t, symbol[i]);
        }
    }
    return std::max(on[n - 1], gap[n - 1]);
}

float top_of(const Steps& steps, int t) { return *std::max_element(steps[t], steps[t] + steps.cols); }

}  // namespace

int symbol_of(char c) {
    static const auto index = [] {
        std::vector<int> out(256, -1);
        for (int i = 1; i < COUNT; i++) out[static_cast<unsigned char>(SIGNS[i])] = i;
        return out;
    }();
    return index[static_cast<unsigned char>(c)];
}
int degree_sign() { return symbol_of('^'); }

int letters(const std::string& text) {
    return static_cast<int>(std::count_if(text.begin(), text.end(), [](char c) { return c >= 'A' && c <= 'Z'; }));
}

std::string free_text(const Steps& steps) {
    std::vector<std::pair<int, int>> marks;  // where, what
    int before = -1;
    for (int t = 0; t < steps.rows; t++) {
        const int k = static_cast<int>(std::max_element(steps[t], steps[t] + steps.cols) - steps[t]);
        if (k && k != before) marks.emplace_back(t, k);
        before = k;
    }
    if (marks.empty()) return "";
    std::vector<int> gaps;
    for (size_t i = 1; i < marks.size(); i++) gaps.push_back(marks[i].first - marks[i - 1].first);
    double usual = 2.0;
    if (!gaps.empty()) {
        auto sorted = gaps;
        std::sort(sorted.begin(), sorted.end());
        const size_t half = sorted.size() / 2;
        usual = std::max(usual, sorted.size() % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2.0);
    }
    std::string out;
    for (size_t i = 0; i < marks.size(); i++) {
        const bool space = (i && gaps[i - 1] > 2.2 * usual) || SIGNS[marks[i].second] == ' ';
        if (space && !out.empty() && out.back() != ' ') out += ' ';
        if (marks[i].second == degree_sign()) out += "\xC2\xB0";
        else if (SIGNS[marks[i].second] != ' ') out += SIGNS[marks[i].second];
    }
    while (!out.empty() && out.back() == ' ') out.pop_back();
    return out;
}

// --- The network --------------------------------------------------------------------------------

struct Reader::Parts {
    Network body;
    cv::Mat1f weights, bias, hand, offset;  // features x glyphs, and features x symbols
    std::vector<int> starts, present;       // glyphs of each symbol, side by side
    float scale;
};

Reader::Reader(const Bytes& body, const Bytes& data) : parts(new Parts{Network(body), {}, {}, {}, {}, {}, {}, 0}) {
    size_t at = 0;
    const auto take = [&](void* to, size_t size) {
        if (at + size > data.size()) throw std::runtime_error("handwriting layer cut short");
        std::memcpy(to, data.data() + at, size);
        at += size;
    };
    int size[3];  // features, glyphs, symbols among them
    take(size, sizeof size);
    const auto matrix = [&](int rows, int cols) { cv::Mat1f m(rows, cols); take(m.data, sizeof(float) * rows * cols); return m; };
    parts->weights = matrix(size[0], size[1]);
    parts->bias = matrix(1, size[1]);
    parts->hand = matrix(size[0], COUNT);
    parts->offset = matrix(1, COUNT);
    take(&parts->scale, sizeof(float));
    parts->starts.resize(size[2]);
    parts->present.resize(size[2]);
    take(parts->starts.data(), sizeof(int) * size[2]);
    take(parts->present.data(), sizeof(int) * size[2]);
    parts->starts.push_back(size[1]);
}
Reader::~Reader() = default;

std::vector<cv::Mat1f> Reader::features(const std::vector<cv::Mat>& strips) const {
    std::vector<cv::Mat1f> out(strips.size());
    std::vector<int> wide, order(strips.size());
    for (const auto& s : strips) wide.push_back(static_cast<int>(std::ceil(48.0 * s.cols / s.rows)));
    std::iota(order.begin(), order.end(), 0);
    std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return wide[a] < wide[b]; });
    for (size_t at = 0; at < order.size(); at += 6) {
        const std::vector<int> part(order.begin() + at, order.begin() + std::min(at + 6, order.size()));
        int width = 320;
        for (int i : part) width = std::max(width, wide[i]);
        std::vector<float> batch(part.size() * 3 * 48 * width, 0.0f);
        for (size_t k = 0; k < part.size(); k++) {
            cv::Mat small;
            cv::resize(strips[part[k]], small, {wide[part[k]], 48});
            for (int c = 0; c < 3; c++) for (int y = 0; y < 48; y++) {
                float* to = batch.data() + ((k * 3 + c) * 48 + y) * width;
                const auto* from = small.ptr<cv::Vec3b>(y);
                for (int x = 0; x < small.cols; x++) to[x] = (from[x][c] / 255.0f - 0.5f) / 0.5f;
            }
        }
        const auto seen = parts->body.run(batch, {static_cast<int64_t>(part.size()), 3, 48, width});
        const int steps = static_cast<int>(seen.shape[1]), size = static_cast<int>(seen.shape[2]);
        for (size_t k = 0; k < part.size(); k++) {
            const int length = std::max(1, static_cast<int>(std::nearbyint(static_cast<double>(steps) * wide[part[k]] / width)));
            out[part[k]] = cv::Mat1f(steps, size, const_cast<float*>(seen.values.data()) + k * steps * size).rowRange(0, length).clone();
        }
    }
    return out;
}

/** Likelihoods made comparable: their logarithms, with all the symbols of a step that together make one. */
static void settle(std::vector<double>& z, float* to) {
    const double best = *std::max_element(z.begin(), z.end());
    double sum = 0;
    for (double& v : z) sum += std::exp(v -= best);
    for (size_t s = 0; s < z.size(); s++) to[s] = static_cast<float>(z[s] - std::log(sum));
}

std::vector<Read> Reader::read(const std::vector<cv::Mat>& strips) const {
    std::vector<Read> out;
    for (const auto& f : features(strips)) {
        cv::Mat1f glyphs = f * parts->weights, own = f * parts->hand;
        Read steps{Steps(f.rows, COUNT), Steps(f.rows, COUNT)};
        for (int t = 0; t < f.rows; t++) {
            float* g = glyphs[t];
            float top = NEVER;
            for (int i = 0; i < glyphs.cols; i++) top = std::max(top, g[i] += parts->bias(0, i));
            double all = 0;
            for (int i = 0; i < glyphs.cols; i++) all += g[i] = std::exp(g[i] - top);
            std::vector<double> known(COUNT, 1e-7);
            for (size_t k = 0; k < parts->present.size(); k++) for (int i = parts->starts[k]; i < parts->starts[k + 1]; i++) known[parts->present[k]] += g[i] / all;
            for (double& v : known) v = std::log(v);
            std::vector<double> adapted(COUNT);
            for (int s = 0; s < COUNT; s++) adapted[s] = parts->scale * known[s] + own(t, s) + parts->offset(0, s);
            settle(adapted, steps.hand[t]);
            settle(known, steps.print[t]);
        }
        out.push_back(steps);
    }
    return out;
}

// --- Weighing the names and the notations -------------------------------------------------------

Lexicon::Lexicon(std::vector<Entry> given, bool backwards) : entries(std::move(given)) {
    for (const auto& [shape, cost] : entries) {
        auto chain = spell(shape);
        if (chain.empty()) chain.push_back(0);
        if (backwards) std::reverse(chain.begin(), chain.end());
        first.push_back(static_cast<int>(symbol.size()));
        for (size_t k = 0; k < chain.size(); k++) twice.push_back(k && chain[k] == chain[k - 1]);
        symbol.insert(symbol.end(), chain.begin(), chain.end());
        last.push_back(static_cast<int>(symbol.size()) - 1);
    }
}

Steps as_digits(const Steps& steps) { return alike(steps, DIGITS); }

cv::Mat1f sweep(const Steps& steps, const Lexicon& lexicon, const std::vector<float>& before) {
    Chains chains(lexicon);
    cv::Mat1f out(steps.rows + 1, static_cast<int>(lexicon.entries.size()), NEVER);
    for (int t = 0; t < steps.rows; t++) {
        chains.step(steps[t], before[t]);
        for (int k = 0; k < out.cols; k++) out(t + 1, k) = chains.ended(k);
    }
    return out;
}

float Decoder::Scores::best() const { return std::max(bare, *std::max_element(names.begin(), names.end())); }

Decoder::Decoder(std::vector<Entry> names, std::vector<Entry> sets)
    : names(std::move(names)), sets(std::move(sets), true), tail(tail_entries()), tail_backwards(tail, true) {}

Decoder::Scores Decoder::line(const Steps& steps) const {
    const Contexts seen(steps);
    const int n = steps.rows;
    const auto head = total(seen.stroke, HEAD), gap = total(seen.stroke, GAP), after = total(seen.nothing, TAIL);
    const Steps turned = backwards(seen.numbers);
    std::vector<float> left(n + 1);
    for (int t = 0; t <= n; t++) left[t] = after[n] - after[n - t];
    const auto back = repeated(turned, tail_backwards, left);
    const cv::Mat1f by_name = sweep(seen.name, names, head), by_sets = sweep(turned, sets, back);  // by_sets from the end
    std::vector<float> follows(n + 1), precedes(n + 1);
    float best = 2 * NEVER;
    for (int t = n; t >= 0; t--) {
        const float* row = by_sets[n - t];
        best = std::max(best, gap[t] + std::max(*std::max_element(row, row + by_sets.cols), back[n - t] - NO_SETS));
        follows[t] = best - gap[t];
    }
    best = 2 * NEVER;
    for (int t = 0; t <= n; t++) {
        const float* row = by_name[t];
        best = std::max(best, *std::max_element(row, row + by_name.cols) - gap[t]);
        precedes[t] = gap[t] + best;
    }
    Scores out{std::vector<float>(by_name.cols, 2 * NEVER), std::vector<float>(by_sets.cols, 2 * NEVER), 2 * NEVER};
    for (int t = 0; t <= n; t++) {
        for (int k = 0; k < by_name.cols; k++) out.names[k] = std::max(out.names[k], by_name(t, k) + follows[t]);
        for (int k = 0; k < by_sets.cols; k++) out.sets[k] = std::max(out.sets[k], precedes[t] + by_sets(n - t, k));
        out.bare = std::max(out.bare, precedes[t] + (back[n - t] - NO_SETS));
    }
    return out;
}

std::vector<Found> Decoder::place(const Steps& steps, const std::string& name, const std::string& sets) const {
    const Contexts seen(steps);
    struct Chain { std::string shape, kind; double cost; int source, target, first, end; };
    std::vector<Chain> chains;
    if (!name.empty()) chains.push_back({name, "name", 0, 0, 1, 0, 0});
    if (!sets.empty()) chains.push_back({sets, "sets", 0, name.empty() ? 0 : 1, 2, 0, 0});
    const int last = !sets.empty() ? 2 : !name.empty() ? 1 : 3, start = name.empty() && sets.empty() ? 3 : 0;
    for (const auto& [shape, cost] : tail) chains.push_back({shape, "tail", cost, last, last, 0, 0});

    std::vector<int> symbol;
    std::vector<char> first, twice, of_name;
    for (auto& c : chains) {
        const auto own = spell(c.shape);
        c.first = static_cast<int>(symbol.size());
        for (size_t k = 0; k < own.size(); k++) {
            first.push_back(!k);
            twice.push_back(k && own[k] == own[k - 1]);
            of_name.push_back(c.kind == "name");
        }
        symbol.insert(symbol.end(), own.begin(), own.end());
        c.end = static_cast<int>(symbol.size()) - 1;
    }
    // Score of being in a state, and the last thing found on the way there.
    struct Cell { double score = NEVER; int past = 0, from = 0; };  // past: what was found before this chain; from: step where it started
    struct Thing { int chain, from, to, previous; };
    const int n = static_cast<int>(symbol.size());
    std::vector<Cell> on(n), gap(n), enter(n);
    std::vector<Thing> found = {{0, 0, 0, 0}};
    double state[4] = {NEVER, NEVER, NEVER, NEVER};
    int past[4] = {0, 0, 0, 0};
    state[start] = 0;
    for (int t = 0; t < steps.rows; t++) {
        for (int i = 0; i < n; i++) {
            if (first[i]) continue;
            Cell before = on[i - 1];
            if (twice[i]) before.score = NEVER;
            enter[i] = gap[i - 1].score > before.score ? gap[i - 1] : before;
        }
        for (const auto& c : chains) enter[c.first] = {state[c.source] - c.cost, past[c.source], t};
        for (int i = 0; i < n; i++) {
            const Steps& view = of_name[i] ? seen.name : seen.numbers;
            if (on[i].score > gap[i].score) gap[i] = on[i];
            gap[i].score += view(t, 0);
            if (enter[i].score > on[i].score) on[i] = enter[i];
            on[i].score += view(t, symbol[i]);
        }
        state[0] += std::max(seen.stroke[t], -HEAD);
        state[1] += sets.empty() ? std::max(seen.nothing[t], -TAIL) : std::max(seen.stroke[t], -GAP);
        state[2] += std::max(seen.nothing[t], -TAIL);
        state[3] += std::max(seen.nothing[t], -TAIL);
        int best[4] = {-1, -1, -1, -1};
        const auto ended = [&](int k) { return std::max(on[chains[k].end].score, gap[chains[k].end].score); };
        for (int k = 0; k < static_cast<int>(chains.size()); k++) {
            int& b = best[chains[k].target];
            if (b < 0 || ended(k) > ended(b)) b = k;
        }
        for (int s = 0; s < 4; s++) {
            const int k = best[s];
            if (k < 0 || ended(k) <= state[s]) continue;
            const Cell& cell = on[chains[k].end].score >= gap[chains[k].end].score ? on[chains[k].end] : gap[chains[k].end];
            state[s] = ended(k);
            past[s] = static_cast<int>(found.size());
            found.push_back({k, cell.from, t + 1, cell.past});
        }
    }
    std::vector<Found> path;
    for (int k = past[last]; k; k = found[k].previous) {
        const Chain& c = chains[found[k].chain];
        const Steps view = part_of(c.kind == "name" ? seen.name : seen.numbers, found[k].from, found[k].to);
        double likeliest = 0;
        for (int t = 0; t < view.rows; t++) likeliest += top_of(view, t);
        path.push_back({c.kind, c.shape, found[k].from, found[k].to, (likeliest - filled(view, c.shape)) / static_cast<double>(c.shape.size())});
    }
    std::reverse(path.begin(), path.end());
    return path;
}
