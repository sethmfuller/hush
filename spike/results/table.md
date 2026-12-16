| Engine | Clip | Profane found | Median latency | Worst latency | WER | Inference/call (mean / p95) | CPU cores avg (renderer + GPU proc) |
|---|---|---|---|---|---|---|---|
| Vosk small-en-us (WASM) | clean | 6/6 | 0.34 s | 0.89 s | 0 | streaming (100 ms chunks) | 0.26 + 0.00 |
| Vosk small-en-us (WASM) | snr10 | 6/6 | 0.32 s | 0.60 s | 0 | streaming (100 ms chunks) | 0.25 + 0.00 |
| Vosk small-en-us (WASM) | snr0 | 5/6 | 0.30 s | 0.36 s | 0.016 | streaming (100 ms chunks) | 0.25 + 0.00 |
| Whisper tiny.en (WebGPU) | clean | 6/6 | 1.25 s | 1.26 s | 0 | 545 / 733 ms | 0.42 + 0.16 |
| Whisper tiny.en (WebGPU) | snr10 | 6/6 | 1.19 s | 2.80 s | 0.1 | 537 / 690 ms | 0.39 + 0.16 |
| Whisper tiny.en (WebGPU) | snr0 | 5/6 | 1.08 s | 2.07 s | 0.1 | 581 / 861 ms | 0.42 + 0.16 |
| Whisper tiny.en (WASM, q8) | clean | 6/6 | 1.91 s | 2.42 s | 0 | 1121 / 1774 ms | 2.65 + 0.00 |
| Whisper tiny.en (WASM, q8) | snr10 | 6/6 | 1.82 s | 2.30 s | 0 | 1055 / 1106 ms | 2.62 + 0.00 |
| Whisper tiny.en (WASM, q8) | snr0 | 6/6 | 1.53 s | 2.28 s | 0.1 | 1028 / 1115 ms | 2.61 + 0.00 |
| Moonshine tiny (WebGPU) | clean | 6/6 | 0.85 s | 0.94 s | 0 | 299 / 392 ms | 0.26 + 0.37 |
| Moonshine tiny (WebGPU) | snr10 | 6/6 | 0.87 s | 0.97 s | 0 | 293 / 354 ms | 0.22 + 0.37 |
| Moonshine tiny (WebGPU) | snr0 | 5/6 | 0.85 s | 0.94 s | 0.1 | 280 / 369 ms | 0.21 + 0.36 |
| Moonshine tiny (WASM, q8) | clean | 6/6 | 0.77 s | 0.88 s | 0 | 222 / 286 ms | 0.77 + 0.00 |
| Moonshine tiny (WASM, q8) | snr10 | 6/6 | 0.76 s | 0.88 s | 0 | 210 / 250 ms | 0.71 + 0.00 |
| Moonshine tiny (WASM, q8) | snr0 | 6/6 | 0.78 s | 2.53 s | 0.1 | 209 / 251 ms | 0.70 + 0.00 |
