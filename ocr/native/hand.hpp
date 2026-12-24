// The writing: what every line says, among the names and the notations it can have. The same as ../hand.py, for the phone; besides,
// each line is also read without what was learnt from the trainers' handwriting: other people have other sheets, also typed ones.
#pragma once
#include <memory>
#include <string>
#include <utility>
#include <vector>

#include <opencv2/core.hpp>

using Bytes = std::vector<unsigned char>;
/** log-probability of every symbol (columns) at every step along a line (rows). */
using Steps = cv::Mat1f;
/** What a name or a notation looks like, and how unusual it is. */
using Entry = std::pair<std::string, float>;

constexpr float NEVER = -1e9f;

int symbol_of(char c);
/** The degree sign is the only symbol of two bytes. */
int degree_sign();
int letters(const std::string& text);
/** The likeliest letters, with a space where there is a gap. */
std::string free_text(const Steps& steps);
inline Steps part_of(const Steps& steps, int from, int to) { return steps.rowRange(std::min(from, to), to); }

/** The same line, read by what was learnt from the handwriting of the trainers and by what the network knew before. */
struct Read { Steps hand, print; };

/** The recogniser of letters: the network without its last layer, and the one adapted to the handwriting of the trainers. */
class Reader {
public:
    Reader(const Bytes& body, const Bytes& hand);
    ~Reader();
    std::vector<Read> read(const std::vector<cv::Mat>& strips) const;
private:
    struct Parts;
    std::unique_ptr<Parts> parts;
    std::vector<cv::Mat1f> features(const std::vector<cv::Mat>& strips) const;
};

/** Every entry as a chain of symbols, one after the other in long arrays. */
struct Lexicon {
    explicit Lexicon(std::vector<Entry> entries, bool backwards = false);
    std::vector<Entry> entries;
    std::vector<int> symbol, first, last;
    std::vector<char> twice;  // the same letter again needs something between the two
};

/** A digit written like a letter, or the other way round. */
Steps as_digits(const Steps& steps);
/** Score of every entry (columns) ended before every step (rows). before[t]: the best explanation of what comes before step t. */
cv::Mat1f sweep(const Steps& steps, const Lexicon& lexicon, const std::vector<float>& before);

struct Found {
    std::string kind, shape;  // kind: "name", "sets" or "tail"
    int from, to;
    double fit;  // cost for each letter against the likeliest reading
};

class Decoder {
public:
    Decoder(std::vector<Entry> names, std::vector<Entry> sets);
    struct Scores {
        std::vector<float> names, sets;
        float bare;
        /** How well the line is explained, whatever it says. */
        float best() const;
    };
    /** The score of every name and of every notation, and the best one without sets. */
    Scores line(const Steps& steps) const;
    /** Where a name and a notation (it can be empty) are on the line, and what follows them. */
    std::vector<Found> place(const Steps& steps, const std::string& name, const std::string& sets) const;
    const Lexicon names, sets;
private:
    const std::vector<Entry> tail;
    const Lexicon tail_backwards;
};
