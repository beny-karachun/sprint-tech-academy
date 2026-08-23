# MediaPipe third-party assets

This directory vendors `@mediapipe/tasks-vision` version `1.0.1` so the recording studio can run person segmentation without a runtime CDN dependency.

- Upstream package: https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.0.1
- Upstream project: https://github.com/google-ai-edge/mediapipe
- License: Apache-2.0
- Vendored files: `vision_bundle.mjs` and the package's `wasm/` runtime files

The model at `assets/models/selfie_segmenter_landscape.tflite` is Google's official MediaPipe Selfie Segmenter landscape model:

https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite
