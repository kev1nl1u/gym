// reader DETECTOR BODY HAND PHOTO SHEET ROWS < WORDS: the reader of the phone on a computer, to compare it with ocr.py.
#include <cstdio>
#include <fstream>
#include <iostream>
#include <iterator>

#include "sheet.hpp"

static Bytes load(const char* path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error(std::string("missing file: ") + path);
    return {std::istreambuf_iterator<char>(in), {}};
}
static void save(const char* path, const Bytes& data) { std::ofstream(path, std::ios::binary).write(reinterpret_cast<const char*>(data.data()), static_cast<std::streamsize>(data.size())); }

int main(int count, char** args) {
    if (count != 7) return std::fprintf(stderr, "usage: reader DETECTOR BODY HAND PHOTO SHEET ROWS < WORDS\n"), 2;
    try {
        const std::string words(std::istreambuf_iterator<char>(std::cin), {});
        const Reading out = read_sheet(load(args[4]), {load(args[1]), load(args[2]), load(args[3])}, words);
        if (!out.sheet.empty()) save(args[5], out.sheet);
        save(args[6], out.rows);
        std::puts(out.json.c_str());
    } catch (const std::exception& e) {
        return std::fprintf(stderr, "%s\n", e.what()), 1;
    }
}
