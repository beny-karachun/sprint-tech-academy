import {
  FilesetResolver,
  ImageSegmenter
} from './vendor/mediapipe/tasks-vision/vision_bundle.mjs';

const FALLBACK_WIDTH = 1280;
const FALLBACK_HEIGHT = 720;
const SEGMENT_INTERVAL_MS = 82;
const WASM_ROOT = new URL('./vendor/mediapipe/tasks-vision/wasm', import.meta.url).href;
const MODEL_URL = new URL('./models/selfie_segmenter_landscape.tflite', import.meta.url).href;

let segmenterPromise = null;

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function lerp(current, target, amount) {
  return current + (target - current) * amount;
}

function waitForVideo(video) {
  if (video.readyState >= 2 && video.videoWidth && video.videoHeight) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('המצלמה נפתחה, אך לא התקבלה ממנה תמונה'));
    }, 8000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener('loadeddata', handleReady);
      video.removeEventListener('error', handleError);
    };
    const handleReady = () => {
      cleanup();
      resolve();
    };
    const handleError = () => {
      cleanup();
      reject(new Error('טעינת תמונת המצלמה נכשלה'));
    };
    video.addEventListener('loadeddata', handleReady, { once: true });
    video.addEventListener('error', handleError, { once: true });
  });
}

async function loadSegmenter() {
  if (segmenterPromise) return segmenterPromise;
  segmenterPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    return ImageSegmenter.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: MODEL_URL,
        delegate: 'CPU'
      },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false
    });
  })().catch((error) => {
    segmenterPromise = null;
    throw error;
  });
  return segmenterPromise;
}

export async function preloadCameraEffects() {
  const segmenter = await loadSegmenter();
  return { labels: segmenter.getLabels?.() || [] };
}

function desiredCropFromPerson(person, sourceWidth, sourceHeight) {
  if (!person) return { x: 0, y: 0, width: 1, height: 1 };

  const sourceAspect = sourceWidth / sourceHeight;
  const personWidth = Math.max(sourceWidth * 0.08, (person.maxX - person.minX) * sourceWidth);
  const personHeight = Math.max(sourceHeight * 0.16, (person.maxY - person.minY) * sourceHeight);
  let height = Math.max(sourceHeight * 0.42, personHeight * 1.1, (personWidth * 1.5) / sourceAspect);
  height = clamp(height, sourceHeight * 0.42, sourceHeight);
  let width = height * sourceAspect;
  if (width > sourceWidth) {
    width = sourceWidth;
    height = width / sourceAspect;
  }

  const centerX = (person.minX + person.maxX) / 2;
  const centerY = person.minY + (person.maxY - person.minY) * 0.43;
  const normalizedWidth = width / sourceWidth;
  const normalizedHeight = height / sourceHeight;
  return {
    x: clamp(centerX - normalizedWidth / 2, 0, 1 - normalizedWidth),
    y: clamp(centerY - normalizedHeight / 2, 0, 1 - normalizedHeight),
    width: normalizedWidth,
    height: normalizedHeight
  };
}

function personBounds(confidence, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let matched = 0;
  const step = 2;

  for (let y = 0; y < height; y += step) {
    const row = y * width;
    for (let x = 0; x < width; x += step) {
      if (confidence[row + x] < 0.52) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      matched += 1;
    }
  }

  if (matched < 24 || maxX <= minX || maxY <= minY) return null;
  return {
    minX: minX / width,
    minY: minY / height,
    maxX: (maxX + 1) / width,
    maxY: (maxY + 1) / height
  };
}

function writePersonMask(maskCanvas, maskState, confidence, width, height) {
  if (maskCanvas.width !== width || maskCanvas.height !== height || !maskState.imageData) {
    maskCanvas.width = width;
    maskCanvas.height = height;
    maskState.imageData = new ImageData(width, height);
  }

  const pixels = maskState.imageData.data;
  for (let index = 0; index < confidence.length; index += 1) {
    const normalized = clamp((confidence[index] - 0.16) / 0.68, 0, 1);
    const smooth = normalized * normalized * (3 - 2 * normalized);
    const offset = index * 4;
    pixels[offset] = 255;
    pixels[offset + 1] = 255;
    pixels[offset + 2] = 255;
    pixels[offset + 3] = Math.round(smooth * 255);
  }
  maskCanvas.getContext('2d', { alpha: true }).putImageData(maskState.imageData, 0, 0);
}

/**
 * Builds a local camera pipeline whose recorded output is auto-framed and can
 * carry an alpha channel. The original MediaStream remains untouched so the
 * studio can archive it separately.
 */
export async function createCameraProcessor({
  sourceStream,
  sourceVideo,
  outputCanvas,
  removeBackground = true,
  autoFrame = true,
  onStatus = () => {}
}) {
  sourceVideo.srcObject = sourceStream;
  sourceVideo.muted = true;
  sourceVideo.playsInline = true;
  await sourceVideo.play();
  await waitForVideo(sourceVideo);

  onStatus('loading');
  const segmenter = await loadSegmenter();
  const labels = segmenter.getLabels?.() || [];
  const labeledPersonIndex = labels.findIndex((label) => String(label).toLowerCase() === 'person');
  const personMaskIndex = labeledPersonIndex >= 0 ? labeledPersonIndex : 1;
  const nativeWidth = sourceVideo.videoWidth || FALLBACK_WIDTH;
  const nativeHeight = sourceVideo.videoHeight || FALLBACK_HEIGHT;

  outputCanvas.width = nativeWidth;
  outputCanvas.height = nativeHeight;
  const outputContext = outputCanvas.getContext('2d', { alpha: true, desynchronized: true });
  if (!outputContext) throw new Error('הדפדפן לא הצליח ליצור משטח עיבוד למצלמה');
  outputContext.imageSmoothingEnabled = true;
  outputContext.imageSmoothingQuality = 'high';

  const maskCanvas = document.createElement('canvas');
  const foregroundCanvas = document.createElement('canvas');
  const foregroundContext = foregroundCanvas.getContext('2d', { alpha: true, desynchronized: true });
  const maskState = { imageData: null };
  let hasMask = false;
  let currentCrop = { x: 0, y: 0, width: 1, height: 1 };
  let targetCrop = { ...currentCrop };
  let animationFrame = 0;
  let stopped = false;
  let lastSegmentAt = -Infinity;
  let lastVideoTime = -1;

  function processSegmentation(timestamp) {
    if (timestamp - lastSegmentAt < SEGMENT_INTERVAL_MS || sourceVideo.currentTime === lastVideoTime) return;
    lastSegmentAt = timestamp;
    lastVideoTime = sourceVideo.currentTime;
    segmenter.segmentForVideo(sourceVideo, timestamp, (result) => {
      const confidenceMasks = result.confidenceMasks || [];
      const mask = confidenceMasks[personMaskIndex] || confidenceMasks[1] || confidenceMasks[0];
      if (!mask) return;
      const confidence = mask.getAsFloat32Array();
      writePersonMask(maskCanvas, maskState, confidence, mask.width, mask.height);
      targetCrop = autoFrame
        ? desiredCropFromPerson(personBounds(confidence, mask.width, mask.height), nativeWidth, nativeHeight)
        : { x: 0, y: 0, width: 1, height: 1 };
      hasMask = true;
    });
  }

  function drawFrame(timestamp) {
    if (stopped) return;
    processSegmentation(timestamp);

    const sourceWidth = sourceVideo.videoWidth || nativeWidth;
    const sourceHeight = sourceVideo.videoHeight || nativeHeight;
    currentCrop.x = lerp(currentCrop.x, targetCrop.x, 0.075);
    currentCrop.y = lerp(currentCrop.y, targetCrop.y, 0.075);
    currentCrop.width = lerp(currentCrop.width, targetCrop.width, 0.075);
    currentCrop.height = lerp(currentCrop.height, targetCrop.height, 0.075);

    let drawingSource = sourceVideo;
    if (removeBackground) {
      if (foregroundCanvas.width !== sourceWidth || foregroundCanvas.height !== sourceHeight) {
        foregroundCanvas.width = sourceWidth;
        foregroundCanvas.height = sourceHeight;
        foregroundContext.imageSmoothingEnabled = true;
        foregroundContext.imageSmoothingQuality = 'high';
      }
      foregroundContext.clearRect(0, 0, sourceWidth, sourceHeight);
      if (hasMask) {
        foregroundContext.globalCompositeOperation = 'copy';
        foregroundContext.drawImage(maskCanvas, 0, 0, sourceWidth, sourceHeight);
        foregroundContext.globalCompositeOperation = 'source-in';
        foregroundContext.drawImage(sourceVideo, 0, 0, sourceWidth, sourceHeight);
        foregroundContext.globalCompositeOperation = 'source-over';
      }
      drawingSource = foregroundCanvas;
    }

    const cropX = currentCrop.x * sourceWidth;
    const cropY = currentCrop.y * sourceHeight;
    const cropWidth = currentCrop.width * sourceWidth;
    const cropHeight = currentCrop.height * sourceHeight;
    outputContext.clearRect(0, 0, nativeWidth, nativeHeight);
    outputContext.drawImage(
      drawingSource,
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      0,
      0,
      nativeWidth,
      nativeHeight
    );
    animationFrame = window.requestAnimationFrame(drawFrame);
  }

  processSegmentation(performance.now());
  drawFrame(performance.now());
  const canvasStream = outputCanvas.captureStream(30);
  const processedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...sourceStream.getAudioTracks()
  ]);
  onStatus('ready');

  return {
    stream: processedStream,
    rawStream: sourceStream,
    effects: {
      autoFrame,
      removeBackground,
      transparentBackground: removeBackground,
      nativeWidth,
      nativeHeight,
      nativeAspectRatio: nativeWidth / nativeHeight,
      processor: 'mediapipe-selfie-segmenter-landscape'
    },
    stop() {
      stopped = true;
      window.cancelAnimationFrame(animationFrame);
      canvasStream.getTracks().forEach((track) => track.stop());
      outputContext.clearRect(0, 0, nativeWidth, nativeHeight);
    }
  };
}
