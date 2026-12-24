// The picture: from the photo of a sheet to a strip for every line written on it. The same as ../page.py, for the phone.
#pragma once
#include <array>
#include <optional>
#include <vector>

#include <opencv2/core.hpp>

using Box = std::array<cv::Point2f, 4>;  // clockwise, from the top left
inline cv::Point2f middle_of(const Box& b) { return (b[0] + b[1] + b[2] + b[3]) / 4.0f; }

/** A line as y = m x + q, with the mean height of its boxes and where it starts and ends. */
struct Line { double m, q, height, start, end; };
/** Top and bottom of a line, from its axis. */
struct Span { double top, bottom; };
/** a, b: colour of the ink; share: how much of the writing has it. */
struct Ink { double a, b, share; };

constexpr int PAPER = 228;  // brightness of clean paper, the same as .strip in public/style.css

/** The photo inside a screenshot, without the bars of the phone. */
cv::Rect trim_bars(const cv::Mat& img);
/** Whether a cut leaves nothing written out. */
bool keeps(const cv::Rect& cut, const std::vector<Box>& texts);
/** Corners of the sheet of paper, when its edge is certain. texts: the written lines, which have to stay inside. */
std::optional<Box> find_sheet(const cv::Mat& img, const std::vector<Box>& texts);
/** The sheet alone, seen from the front; the text boxes become the ones on it. */
cv::Mat straighten(const cv::Mat& img, const Box& sheet, std::vector<Box>& boxes);
/** The picture without the pencil, or as it is when the pen has no colour of its own. */
cv::Mat pen_only(const cv::Mat& img, Ink& ink);
/** How dark every pixel is, thin strokes only. */
cv::Mat1f strokes(const cv::Mat& img);
/** The boxes of each written line, left to right. */
std::vector<std::vector<Box>> group(std::vector<Box> boxes);
/** Heights of the long lines drawn across the sheet between one day and the next. */
std::vector<double> rules(const cv::Mat1f& ink);
Line axis(const std::vector<Box>& boxes);
Box quad(const Line& line, double top, double bottom);
std::vector<Span> bands(const cv::Mat1f& ink, const std::vector<Line>& lines);
/** Every line cut out straight, with some room above and below. */
std::vector<cv::Mat> strips(const cv::Mat& img, const std::vector<Line>& lines, const std::vector<Span>& spans, double margin);
/** A clean picture of every line, with the weights noted in pencil and without the lines around it. */
std::vector<cv::Mat> pictures(const cv::Mat& img, const cv::Mat& pen, const std::vector<Line>& lines, const std::vector<Span>& spans, const std::vector<std::vector<Box>>& words);
