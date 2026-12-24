#include "network.hpp"

#include <algorithm>
#include <thread>

namespace {

Ort::Env& environment() {
    static Ort::Env env = [] {
        Ort::Env made(ORT_LOGGING_LEVEL_ERROR, "reader");
        made.DisableTelemetryEvents();
        return made;
    }();
    return env;
}

Ort::SessionOptions options() {
    Ort::SessionOptions out;
    // The slow cores of a phone would only be waited for.
    out.SetIntraOpNumThreads(static_cast<int>(std::clamp(std::thread::hardware_concurrency(), 1u, 4u)));
    out.SetGraphOptimizationLevel(ORT_ENABLE_ALL);
    out.DisableCpuMemArena();  // every photo has its own size: memory kept for the next one is only wasted
    return out;
}

}  // namespace

Network::Network(const std::vector<unsigned char>& model) : session(environment(), model.data(), model.size(), options()) {
    Ort::AllocatorWithDefaultOptions memory;
    input_name = session.GetInputNameAllocated(0, memory).get();
    output_name = session.GetOutputNameAllocated(0, memory).get();
}

Network::Output Network::run(std::vector<float>& input, const std::vector<int64_t>& shape) const {
    const auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    const Ort::Value in = Ort::Value::CreateTensor<float>(memory, input.data(), input.size(), shape.data(), shape.size());
    const char* from[] = {input_name.c_str()};
    const char* to[] = {output_name.c_str()};
    auto out = session.Run(Ort::RunOptions{nullptr}, from, &in, 1, to, 1);
    const auto info = out[0].GetTensorTypeAndShapeInfo();
    const float* values = out[0].GetTensorData<float>();
    return {std::vector<float>(values, values + info.GetElementCount()), info.GetShape()};
}
