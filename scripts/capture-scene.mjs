#!/usr/bin/env node

import { writeFile } from 'node:fs/promises';

const lesson = Number(process.argv[2] || 0);
const scene = Number(process.argv[3] || 0);
const output = process.argv[4] || `/tmp/sprint-scene-${lesson + 1}-${scene + 1}.png`;
const width = Number(process.argv[5] || 1440);
const height = Number(process.argv[6] || 1000);
const cdpPort = process.env.SPRINT_CDP_PORT || '9222';
const baseUrl = process.env.SPRINT_BASE_URL || 'http://127.0.0.1:4173/';
const pages = await fetch(`http://127.0.0.1:${cdpPort}/json/list`).then((response) => response.json());
const page = pages.find((item) => item.type === 'page');
if (!page) throw new Error('No Chrome page target found');

const socket = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
let id = 0;

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (!pending.has(message.id)) return;
  pending.get(message.id)(message.result);
  pending.delete(message.id);
});

await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

function cdp(method, params = {}) {
  const commandId = ++id;
  socket.send(JSON.stringify({ id: commandId, method, params }));
  return new Promise((resolve) => pending.set(commandId, resolve));
}

await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
await cdp('Page.navigate', { url: baseUrl });
await new Promise((resolve) => setTimeout(resolve, 1500));
await cdp('Runtime.evaluate', {
  expression: `(() => {
    const doc = document.querySelector('#course-frame').contentDocument;
    doc.querySelector('.path-step[data-lesson="${lesson}"]').click();
    doc.querySelector('#scene-navigation button[data-scene="${scene}"]').click();
    doc.querySelector('.lesson-stage').scrollIntoView({ block: 'start' });
  })()`
});
await new Promise((resolve) => setTimeout(resolve, 1300));
const screenshot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(output, Buffer.from(screenshot.data, 'base64'));
console.log(output);
socket.close();
