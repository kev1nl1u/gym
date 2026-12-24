// Reads a photo of a workout sheet. The same as ../ocr.py, for the phone.
#pragma once
#include <string>

#include "hand.hpp"

/** What is needed to read: the network that finds the text, the one that reads it, its last layer (see assets.py). */
struct Tools { Bytes detector, body, hand; };
/** words: a line for each name and notation, "N shape cost" or "S shape cost" separated by tabs. */
struct Reading {
    std::string json;  // as ocr.py prints it
    Bytes sheet;       // JPEG of the sheet alone, empty when it is the whole photo
    Bytes rows;        // JPEG with all the lines, one under the other
};
/** Throws when the photo cannot be read. */
Reading read_sheet(const Bytes& photo, const Tools& tools, const std::string& words);
