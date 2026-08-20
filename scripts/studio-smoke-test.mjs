#!/usr/bin/env node

const pages = await fetch('http://127.0.0.1:9223/json/list').then((response) => response.json());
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
await cdp('Page.navigate', { url: 'http://127.0.0.1:4173/studio.html' });
await new Promise((resolve) => setTimeout(resolve, 1800));

const initial = await evaluate(`(() => {
  const frame = document.querySelector('#presentation-preview');
  return {
    lessons: document.querySelector('#lesson-select').options.length,
    scenes: document.querySelectorAll('#scene-track button').length,
    promptWords: document.querySelectorAll('#prompt-text .prompt-word').length,
    title: document.querySelector('#scene-title').textContent,
    frameType: frame.contentDocument.querySelector('#lesson-visual')?.dataset.sceneType,
    studioPreview: frame.contentDocument.body.classList.contains('is-studio-preview'),
    recorderSupported: Boolean(window.MediaRecorder && navigator.mediaDevices)
  };
})()`);

if (initial.lessons !== 4 || initial.scenes !== 6 || initial.promptWords < 5 || initial.frameType !== 'title' || !initial.studioPreview) {
  throw new Error(`Initial studio state failed: ${JSON.stringify(initial)}`);
}

const interaction = await evaluate(`(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const select = document.querySelector('#lesson-select');
  select.value = '2';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(120);
  document.querySelector('#scene-track button[data-scene="3"]').click();
  document.querySelector('#pace-control button[data-pace="0.85"]').click();
  document.querySelector('#sync-control button[data-sync="manual"]').click();
  await wait(180);
  const frame = document.querySelector('#presentation-preview');
  return {
    lesson: select.value,
    scene: document.querySelector('#scene-eyebrow').textContent,
    activeScene: document.querySelector('#scene-track button.is-active')?.dataset.scene,
    pace: document.querySelector('#pace-control button.is-active')?.dataset.pace,
    sync: document.querySelector('#sync-control button.is-active')?.dataset.sync,
    frameType: frame.contentDocument.querySelector('#lesson-visual')?.dataset.sceneType,
    prompt: document.querySelector('#prompt-text').textContent.trim()
  };
})()`);

if (interaction.lesson !== '2' || interaction.activeScene !== '3' || interaction.pace !== '0.85' || interaction.sync !== 'manual' || interaction.frameType !== 'compare' || !interaction.prompt) {
  throw new Error(`Studio interaction failed: ${JSON.stringify(interaction)}`);
}

console.log(JSON.stringify({ initial, interaction }, null, 2));
socket.close();
