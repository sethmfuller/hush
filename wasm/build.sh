#!/usr/bin/env bash
# Builds the speech recognizer (sherpa-onnx compiled to WebAssembly) into $OUT:
# hush-asr.js (an ES module for a Web Worker) and hush-asr.wasm.
#
# sherpa-onnx and Emscripten are pinned below and used unmodified: their libraries are built
# with sherpa-onnx's own CMake options for WebAssembly, then linked with hush-asr.c. Needs git,
# cmake, make and python3. Takes about 20 minutes. The release workflow does not run this: the
# output is uploaded once to a GitHub release (see .github/workflows/recognizer-assets.yml) and
# build.mjs downloads it.
set -euo pipefail

SHERPA_ONNX_TAG=v2.0.4
EMSDK_VERSION=4.0.23

HERE=$(cd "$(dirname "$0")" && pwd)
WORK=${WORK:-$HERE/../.cache/wasm-build}
OUT=${OUT:-$HERE/../.cache/wasm-out}
JOBS=${JOBS:-$(nproc 2>/dev/null || sysctl -n hw.ncpu)}
mkdir -p "$WORK" "$OUT"
WORK=$(cd "$WORK" && pwd)
OUT=$(cd "$OUT" && pwd)

if [ ! -d "$WORK/emsdk" ]; then
  git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$WORK/emsdk"
fi
"$WORK/emsdk/emsdk" install "$EMSDK_VERSION"
"$WORK/emsdk/emsdk" activate "$EMSDK_VERSION" > /dev/null
# shellcheck disable=SC1091
source "$WORK/emsdk/emsdk_env.sh" > /dev/null 2>&1

SRC=$WORK/sherpa-onnx-$SHERPA_ONNX_TAG
if [ ! -d "$SRC" ]; then
  git -c advice.detachedHead=false clone --depth 1 --branch "$SHERPA_ONNX_TAG" https://github.com/k2-fsa/sherpa-onnx "$SRC"
fi

BUILD=$WORK/build-$SHERPA_ONNX_TAG
# The same options as sherpa-onnx's build-wasm-simd-asr.sh, without its demo page.
emcmake cmake -S "$SRC" -B "$BUILD" \
  -DCMAKE_BUILD_TYPE=Release \
  -DSHERPA_ONNX_ENABLE_PYTHON=OFF \
  -DSHERPA_ONNX_ENABLE_TESTS=OFF \
  -DSHERPA_ONNX_ENABLE_CHECK=OFF \
  -DBUILD_SHARED_LIBS=OFF \
  -DSHERPA_ONNX_ENABLE_PORTAUDIO=OFF \
  -DSHERPA_ONNX_ENABLE_JNI=OFF \
  -DSHERPA_ONNX_ENABLE_C_API=ON \
  -DSHERPA_ONNX_ENABLE_TTS=OFF \
  -DSHERPA_ONNX_ENABLE_WEBSOCKET=OFF \
  -DSHERPA_ONNX_ENABLE_GPU=OFF \
  -DSHERPA_ONNX_ENABLE_WASM=ON \
  -DSHERPA_ONNX_ENABLE_BINARY=OFF \
  -DSHERPA_ONNX_LINK_LIBSTDCPP_STATICALLY=OFF
cmake --build "$BUILD" --target sherpa-onnx-c-api -j "$JOBS"

EXPORTS=_malloc,_free,_HushCreateRecognizer,_SherpaOnnxDestroyOnlineRecognizer,\
_SherpaOnnxCreateOnlineStreamWithHotwords,_SherpaOnnxDestroyOnlineStream,\
_SherpaOnnxOnlineStreamAcceptWaveform,_SherpaOnnxIsOnlineStreamReady,_SherpaOnnxDecodeOnlineStream,\
_SherpaOnnxOnlineStreamIsEndpoint,_SherpaOnnxOnlineStreamReset,\
_SherpaOnnxGetOnlineStreamResultAsJson,_SherpaOnnxDestroyOnlineStreamResultJson

# Extension pages forbid eval (DYNAMIC_EXECUTION=0). The model files go in the in-memory
# filesystem, so memory must be able to grow past the model's size.
mapfile -t LIBS < <(find "$BUILD" -name '*.a' | sort)
emcc -O3 "$HERE/hush-asr.c" -I "$SRC" -o "$OUT/hush-asr.js" \
  -Wl,--start-group "${LIBS[@]}" -Wl,--end-group \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createHushAsr -sENVIRONMENT=worker \
  -sDYNAMIC_EXECUTION=0 -sFORCE_FILESYSTEM=1 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=128MB \
  -sSTACK_SIZE=10MB -sEXPORTED_FUNCTIONS="$EXPORTS" \
  -sEXPORTED_RUNTIME_METHODS=FS,HEAPF32,UTF8ToString,stringToNewUTF8

ls -l "$OUT"
