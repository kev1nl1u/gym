# The reader of the phone: a library for Android, a command for a computer. Built by build.sh.
cmake_minimum_required(VERSION 3.22)
project(reader CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(OpenCV REQUIRED COMPONENTS core imgproc geometry imgcodecs)
add_library(onnxruntime SHARED IMPORTED)
set_target_properties(onnxruntime PROPERTIES IMPORTED_LOCATION "${ORT_LIB}" INTERFACE_INCLUDE_DIRECTORIES "${ORT_INCLUDE}")

set(SOURCES sheet.cpp page.cpp hand.cpp network.cpp)
option(COMMAND "The command, also for a phone: to try it with adb shell" OFF)
if(ANDROID AND NOT COMMAND)
  add_library(reader SHARED ${SOURCES} jni.cpp)
  # Only what Java calls stays visible.
  target_link_options(reader PRIVATE "-Wl,--version-script=${CMAKE_CURRENT_SOURCE_DIR}/exports.txt" -Wl,--gc-sections -Wl,-z,max-page-size=16384)
  set_target_properties(reader PROPERTIES LINK_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/exports.txt")
else()
  add_executable(reader ${SOURCES} main.cpp)
endif()
target_compile_options(reader PRIVATE -Wall -Wextra -Wno-unused-parameter -ffunction-sections -fdata-sections)
target_link_libraries(reader PRIVATE ${OpenCV_LIBS} onnxruntime)
