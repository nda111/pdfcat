What text in images is read with (src/ocr/lines.ts). From PaddleOCR (https://github.com/PaddlePaddle/PaddleOCR), under the Apache License 2.0, as published by PaddlePaddle on Hugging Face:

- `find.onnx`: PaddlePaddle/PP-OCRv6_small_det_onnx, revision 28fe5895c24fd108c19eb3e8479f4ab385fbfc62 (`inference.onnx`)
- `read.onnx`, `letters.txt`: PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx, revision 5c6f574b8e2230adf4287b33e736d71b9fabd28e (`inference.onnx`, and the letters listed in `inference.yml`)
- `LICENSE`: PaddleOCR's. `onnxruntime-LICENSE`, `onnxruntime-ThirdPartyNotices.txt`: of the engine they're run with (https://github.com/microsoft/onnxruntime), whose package comes without them. All of them are in what the build writes to THIRD_PARTY_NOTICES.txt
- `words.txt`: the 50,000 most frequent words in Korean and in English, with how often each is (`ko_50k.txt`, `en_50k.txt` of https://github.com/hermitdave/FrequencyWords, 2018, from OpenSubtitles), under CC BY-SA 4.0. Corrections of text read in scans are chosen by it (src/ocr/suggest.ts)
