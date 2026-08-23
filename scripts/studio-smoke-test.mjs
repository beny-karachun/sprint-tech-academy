#!/usr/bin/env node

const cdpPort = process.env.SPRINT_CDP_PORT || '9223';
const baseUrl = process.env.SPRINT_BASE_URL || 'http://127.0.0.1:4173/';
const pages = await fetch(`http://127.0.0.1:${cdpPort}/json/list`).then((response) => response.json());
const page = pages.find((item) => item.type === 'page');
if (!page) throw new Error('No Chrome page target found');

const socket = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
let commandId = 0;

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) reject(new Error(message.error.message));
  else resolve(message.result);
});

await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

function cdp(method, params = {}) {
  const id = ++commandId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Page.navigate', { url: new URL('studio.html', baseUrl).href });
await new Promise((resolve) => setTimeout(resolve, 1800));

const initial = await evaluate(`(() => {
  const frame = document.querySelector('#presentation-preview');
  return {
    chapters: document.querySelector('#chapter-select').options.length,
    chapter: document.querySelector('#chapter-select').selectedOptions[0]?.textContent,
    lessons: document.querySelector('#lesson-select').options.length,
    scenes: document.querySelectorAll('#scene-track button').length,
    promptWords: document.querySelectorAll('#prompt-text .prompt-word').length,
    title: document.querySelector('#scene-title').textContent,
    frameType: frame.contentDocument.querySelector('#lesson-visual')?.dataset.sceneType,
    studioPreview: frame.contentDocument.body.classList.contains('is-studio-preview'),
    recorderSupported: Boolean(window.MediaRecorder && navigator.mediaDevices),
    cameraEffectsHidden: document.querySelector('#camera-effects').hidden,
    cameraAutoFrame: document.querySelector('#camera-auto-frame').checked,
    cameraRemoveBackground: document.querySelector('#camera-remove-background').checked
  };
})()`);

if (initial.chapters !== 2 || !initial.chapter?.includes('מבוא והתקנה') || initial.lessons !== 8 || initial.scenes < 6 || initial.promptWords < 5 || initial.frameType !== 'title' || !initial.studioPreview || !initial.cameraEffectsHidden || !initial.cameraAutoFrame || !initial.cameraRemoveBackground) {
  throw new Error(`Initial studio state failed: ${JSON.stringify(initial)}`);
}

const interaction = await evaluate(`(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const select = document.querySelector('#lesson-select');
  select.value = '2';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(120);
  document.querySelector('#scene-track button[data-scene="3"]').click();
  const speed = document.querySelector('#teleprompter-speed');
  speed.value = '150';
  speed.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(180);
  const frame = document.querySelector('#presentation-preview');
  return {
    lesson: select.value,
    scene: document.querySelector('#scene-eyebrow').textContent,
    activeScene: document.querySelector('#scene-track button.is-active')?.dataset.scene,
    speed: document.querySelector('#teleprompter-speed').value,
    speedLabel: document.querySelector('#teleprompter-speed-output').textContent,
    frameType: frame.contentDocument.querySelector('#lesson-visual')?.dataset.sceneType,
    prompt: document.querySelector('#prompt-text').textContent.trim()
  };
})()`);

if (interaction.lesson !== '2' || interaction.activeScene !== '3' || interaction.speed !== '150' || !interaction.speedLabel.includes('150') || interaction.frameType !== 'compare' || !interaction.prompt) {
  throw new Error(`Studio interaction failed: ${JSON.stringify(interaction)}`);
}

const camera = await evaluate(`(async () => {
  const cameraMode = document.querySelector('input[name="capture-mode"][value="camera"]');
  cameraMode.checked = true;
  cameraMode.dispatchEvent(new Event('change', { bubbles: true }));
  const cameraModule = await import('/assets/camera-processor.js?v=20260823-10');
  const model = await cameraModule.preloadCameraEffects();
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = 1024;
  sourceCanvas.height = 768;
  const sourceContext = sourceCanvas.getContext('2d');
  sourceContext.fillStyle = '#345';
  sourceContext.fillRect(0, 0, sourceCanvas.width, sourceCanvas.height);
  const sourceVideo = document.createElement('video');
  sourceVideo.muted = true;
  sourceVideo.playsInline = true;
  const outputCanvas = document.createElement('canvas');
  const sourceStream = sourceCanvas.captureStream(15);
  const processor = await cameraModule.createCameraProcessor({
    sourceStream,
    sourceVideo,
    outputCanvas,
    autoFrame: true,
    removeBackground: true
  });
  await new Promise((resolve) => setTimeout(resolve, 180));
  const pipeline = {
    videoTracks: processor.stream.getVideoTracks().length,
    width: outputCanvas.width,
    height: outputCanvas.height,
    effects: processor.effects
  };
  processor.stop();
  sourceStream.getTracks().forEach((track) => track.stop());
  return {
    effectsVisible: !document.querySelector('#camera-effects').hidden,
    status: document.querySelector('#camera-effects-status').textContent,
    labels: model.labels,
    modelResponse: await fetch('/assets/models/selfie_segmenter_landscape.tflite').then((response) => ({ ok: response.ok, size: Number(response.headers.get('content-length')) || 0 })),
    pipeline
  };
})()`);

if (!camera.effectsVisible || !camera.status.includes('זום ומעקב') || !camera.modelResponse.ok || camera.modelResponse.size < 200000 || camera.pipeline.videoTracks !== 1 || camera.pipeline.width !== 1024 || camera.pipeline.height !== 768 || camera.pipeline.effects.nativeAspectRatio !== 4 / 3 || !camera.pipeline.effects.removeBackground) {
  throw new Error(`Camera effects failed: ${JSON.stringify(camera)}`);
}

console.log(JSON.stringify({ initial, interaction, camera }, null, 2));
socket.close();
