// A network, run on the processor: no connection, and nothing is ever sent.
#pragma once
#include <cstdint>
#include <vector>

#include <onnxruntime_cxx_api.h>

class Network {
public:
    explicit Network(const std::vector<unsigned char>& model);
    struct Output { std::vector<float> values; std::vector<int64_t> shape; };
    Output run(std::vector<float>& input, const std::vector<int64_t>& shape) const;
private:
    mutable Ort::Session session;
    std::string input_name, output_name;
};
