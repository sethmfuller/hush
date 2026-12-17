// The speech recognizer's C entry points, compiled to WebAssembly with sherpa-onnx by
// scripts/build-recognizer-wasm.sh. Filling sherpa-onnx's config struct here, in C, keeps
// the JavaScript side free of struct offsets. Model files are read from the Emscripten
// filesystem, where the worker writes them first.
#include <string.h>

#include "sherpa-onnx/c-api/c-api.h"

const SherpaOnnxOnlineRecognizer *HushCreateRecognizer(const char *encoder, const char *decoder,
                                                       const char *joiner, const char *tokens,
                                                       const char *bpe_vocab, float hotwords_score) {
  SherpaOnnxOnlineRecognizerConfig c;
  memset(&c, 0, sizeof(c));
  c.feat_config.sample_rate = 16000;
  c.feat_config.feature_dim = 80;
  c.model_config.transducer.encoder = encoder;
  c.model_config.transducer.decoder = decoder;
  c.model_config.transducer.joiner = joiner;
  c.model_config.tokens = tokens;
  c.model_config.num_threads = 1;
  c.model_config.provider = "cpu";
  c.model_config.modeling_unit = "bpe";
  c.model_config.bpe_vocab = bpe_vocab;
  // Beam search is needed for hotwords, which raise the score of blocked words.
  c.decoding_method = "modified_beam_search";
  c.max_active_paths = 4;
  c.hotwords_score = hotwords_score;
  // An utterance ends after 0.8 s of silence, or 2.4 s if nothing was said, or at 20 s.
  c.enable_endpoint = 1;
  c.rule1_min_trailing_silence = 2.4f;
  c.rule2_min_trailing_silence = 0.8f;
  c.rule3_min_utterance_length = 20.0f;
  return SherpaOnnxCreateOnlineRecognizer(&c);
}
