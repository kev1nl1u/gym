// What Native.java calls: see sheet.hpp.
#include <jni.h>

#include <stdexcept>

#include "sheet.hpp"

static Bytes bytes(JNIEnv* env, jbyteArray from) {
    Bytes out(static_cast<size_t>(env->GetArrayLength(from)));
    env->GetByteArrayRegion(from, 0, static_cast<jsize>(out.size()), reinterpret_cast<jbyte*>(out.data()));
    return out;
}
static jbyteArray array(JNIEnv* env, const void* data, size_t size) {
    const jbyteArray out = env->NewByteArray(static_cast<jsize>(size));
    if (out) env->SetByteArrayRegion(out, 0, static_cast<jsize>(size), static_cast<const jbyte*>(data));
    return out;
}

extern "C" JNIEXPORT jobjectArray JNICALL Java_in_lkev_palestra_Native_read(JNIEnv* env, jclass, jbyteArray photo, jbyteArray detector, jbyteArray body, jbyteArray hand, jbyteArray words) {
    try {
        const Bytes list = bytes(env, words);
        const Reading found = read_sheet(bytes(env, photo), {bytes(env, detector), bytes(env, body), bytes(env, hand)}, std::string(list.begin(), list.end()));
        const jobjectArray out = env->NewObjectArray(3, env->FindClass("[B"), nullptr);
        if (!out) return nullptr;
        env->SetObjectArrayElement(out, 0, array(env, found.json.data(), found.json.size()));
        if (!found.sheet.empty()) env->SetObjectArrayElement(out, 1, array(env, found.sheet.data(), found.sheet.size()));
        env->SetObjectArrayElement(out, 2, array(env, found.rows.data(), found.rows.size()));
        return out;
    } catch (const std::exception& e) {
        env->ThrowNew(env->FindClass("java/lang/RuntimeException"), e.what());
        return nullptr;
    }
}
