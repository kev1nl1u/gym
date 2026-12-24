#!/bin/bash
# The reader of the photos for the phone, from its sources: ocr/native/build.sh [ABI...]
# Makes the libraries in android/app/src/main/jniLibs/<ABI> and the networks in android/app/src/main/assets/reader. Everything else stays in
# ~/.cache/palestra: about 4 GB, a quarter of an hour the first time. "host" instead of an ABI: the command to compare it with ocr.py.
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
app=$here/../../android/app/src/main
cache=${PALESTRA_CACHE:-$HOME/.cache/palestra}
# ONNX Runtime: from 1.29 on it reports to Microsoft on its own, and adds to the app what it needs for that. This one does not, reads the
# same and is half the size. Only the library is taken, not the package for Gradle.
OPENCV=5.1.0 ORT=1.22.0 NDK=android-ndk-r31-beta1
mkdir -p "$cache"

# fetch FILE SHA256 ADDRESS
fetch() {
  [ -f "$cache/$1" ] || curl -fL --retry 3 -o "$cache/$1" "$3"
  echo "$2  $cache/$1" | sha256sum -c --quiet
}
fetch "opencv-$OPENCV.tar.gz" 638c1dae7e37e45afea21aa217dc667ad7cf57acc66cdf652c074f1e0e5ad6d2 "https://github.com/opencv/opencv/archive/refs/tags/$OPENCV.tar.gz"
[ -d "$cache/opencv-$OPENCV" ] || tar xzf "$cache/opencv-$OPENCV.tar.gz" -C "$cache"
[ -x "$cache/tools/bin/cmake" ] || { python3 -m venv "$cache/tools"; "$cache/tools/bin/pip" install -q cmake==4.5.1 ninja; }
export PATH=$cache/tools/bin:$PATH

# The parts of OpenCV that are used, and nothing else.
options=(-GNinja -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DBUILD_LIST=core,imgproc,geometry,imgcodecs
  -DBUILD_TESTS=OFF -DBUILD_PERF_TESTS=OFF -DBUILD_EXAMPLES=OFF -DBUILD_opencv_apps=OFF -DBUILD_JAVA=OFF -DBUILD_opencv_python3=OFF -DBUILD_ANDROID_PROJECTS=OFF -DBUILD_ANDROID_EXAMPLES=OFF
  -DWITH_OPENCL=OFF -DWITH_ITT=OFF -DWITH_TIFF=OFF -DWITH_OPENJPEG=OFF -DWITH_JASPER=OFF -DWITH_OPENEXR=OFF -DWITH_AVIF=OFF -DWITH_JPEGXL=OFF -DWITH_IMGCODEC_GIF=OFF
  -DWITH_IMGCODEC_HDR=OFF -DWITH_IMGCODEC_SUNRASTER=OFF -DWITH_IMGCODEC_PXM=OFF -DWITH_IMGCODEC_PFM=OFF -DWITH_PROTOBUF=OFF -DWITH_FLATBUFFERS=OFF -DWITH_EIGEN=OFF -DWITH_LAPACK=OFF
  -DWITH_QUIRC=OFF -DWITH_FFMPEG=OFF -DWITH_GTK=OFF -DWITH_FREETYPE=OFF -DWITH_HARFBUZZ=OFF -DCV_TRACE=OFF -DBUILD_JPEG=ON -DBUILD_PNG=ON -DBUILD_WEBP=ON -DBUILD_ZLIB=ON -DENABLE_PIC=ON)

fetch "ort-$ORT.tgz" bb76395092d150b52c7092dc6b8f2fe4d80f0f3bf0416d2f269193e347e24702 "https://github.com/microsoft/onnxruntime/releases/download/v$ORT/onnxruntime-linux-aarch64-$ORT.tgz"
[ -d "$cache/onnxruntime-linux-aarch64-$ORT" ] || tar xzf "$cache/ort-$ORT.tgz" -C "$cache"

for abi in "${@:-arm64-v8a armeabi-v7a}"; do for abi in $abi; do
  own=()
  if [ "$abi" = host ]; then
    ort=(-DORT_LIB="$cache/onnxruntime-linux-aarch64-$ORT/lib/libonnxruntime.so.$ORT" -DORT_INCLUDE="$cache/onnxruntime-linux-aarch64-$ORT/include")
  else
    # The one for ARM computers; on the others "ndk;31.0.16996043" of the Android SDK is the same.
    fetch "$NDK.zip" 5f11af4de8ab987d2f63ae485c3bc1fc0f90dffcc41716fe0ef70a6f581847f9 "https://dl.google.com/android/repository/$NDK-linux-arm64.zip"
    [ -d "$cache/$NDK" ] || unzip -q "$cache/$NDK.zip" -d "$cache"
    fetch "ort-$ORT.aar" 04a4617a9c797cf49225595e45b5546081cb34c86ac817581141577d3b7dbfe2 "https://repo.maven.apache.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/$ORT/onnxruntime-android-$ORT.aar"
    [ -d "$cache/ort-$ORT" ] || unzip -q "$cache/ort-$ORT.aar" 'jni/*' 'headers/*' -d "$cache/ort-$ORT"
    own=(-DCMAKE_TOOLCHAIN_FILE="$cache/$NDK/build/cmake/android.toolchain.cmake" -DANDROID_ABI="$abi" -DANDROID_PLATFORM=26 -DANDROID_STL=c++_static)
    ort=(-DORT_LIB="$cache/ort-$ORT/jni/$abi/libonnxruntime.so" -DORT_INCLUDE="$cache/ort-$ORT/headers")
  fi
  cv=$cache/opencv-$abi
  if [ ! -d "$cv" ]; then
    cmake -S "$cache/opencv-$OPENCV" -B "$cache/build/opencv-$abi" -DCMAKE_INSTALL_PREFIX="$cv.part" "${options[@]}" "${own[@]}" > "$cache/opencv-$abi.log"
    nice ninja -C "$cache/build/opencv-$abi" install >> "$cache/opencv-$abi.log"
    mv "$cv.part" "$cv"
  fi
  config=$(dirname "$(find "$cv" -name OpenCVConfig.cmake | sort | tail -1)")
  cmake --fresh -S "$here" -B "$cache/build/reader-$abi" -GNinja -DCMAKE_BUILD_TYPE=Release -DOpenCV_DIR="$config" "${own[@]}" "${ort[@]}" > "$cache/reader-$abi.log"
  ninja -C "$cache/build/reader-$abi"
  if [ "$abi" != host ]; then
    mkdir -p "$app/jniLibs/$abi"
    cp "$cache/ort-$ORT/jni/$abi/libonnxruntime.so" "$app/jniLibs/$abi/"
    "$cache/$NDK"/toolchains/llvm/prebuilt/*/bin/llvm-strip --strip-unneeded -o "$app/jniLibs/$abi/libreader.so" "$cache/build/reader-$abi/libreader.so"
  fi
done; done
"$here/../venv/bin/python" -I "$here/assets.py" "$app/assets/reader"
"$here/licences.sh" "$cache/opencv-$OPENCV" "$cache/onnxruntime-linux-aarch64-$ORT" > "$app/assets/reader/notices.txt"
ls -l "$app"/jniLibs/* "$app/assets/reader"
