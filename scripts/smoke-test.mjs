#!/usr/bin/env node

const cdpPort = process.env.SPRINT_CDP_PORT || '9222';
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

async function evaluate(expression, awaitPromise = true) {
  const result = await cdp('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Page.navigate', { url: 'http://127.0.0.1:4173/' });
await new Promise((resolve) => setTimeout(resolve, 1800));

const initial = await evaluate(`(() => {
  const doc = document.querySelector('#course-frame').contentDocument;
  return {
    title: doc.querySelector('#lesson-title')?.textContent,
    lessonCount: doc.querySelectorAll('.path-step[data-panel="lesson"]').length,
    audioSource: doc.querySelector('#lesson-audio')?.getAttribute('src'),
    sceneCount: doc.querySelectorAll('#scene-navigation button').length,
    initialSceneType: doc.querySelector('#lesson-visual')?.dataset.sceneType
  };
})()`);

if (initial.title !== 'מהו Shell?' || initial.lessonCount !== 4 || !initial.audioSource || initial.sceneCount !== 6 || initial.initialSceneType !== 'title') {
  throw new Error(`Initial course state failed: ${JSON.stringify(initial)}`);
}

const sceneSync = await evaluate(`(async () => {
  const frame = document.querySelector('#course-frame');
  const doc = frame.contentDocument;
  const audio = doc.querySelector('#lesson-audio');
  if (audio.readyState === 0) {
    await new Promise((resolve) => audio.addEventListener('loadedmetadata', resolve, { once: true }));
  }
  const tick = (time) => {
    audio.currentTime = time;
    audio.dispatchEvent(new frame.contentWindow.Event('timeupdate'));
    return doc.querySelector('#lesson-visual').dataset.sceneType;
  };
  const at10 = tick(10);
  const at24 = tick(24);
  doc.querySelector('#scene-navigation button[data-scene="4"]').click();
  const clickedScene = doc.querySelector('#lesson-visual').dataset.sceneType;
  const typedCommand = doc.querySelector('.live-typing')?.textContent;
  tick(0);
  return { at10, at24, clickedScene, typedCommand, currentLabel: doc.querySelector('#scene-count').textContent };
})()`);

if (sceneSync.at10 !== 'compare' || sceneSync.at24 !== 'flow' || sceneSync.clickedScene !== 'terminal' || sceneSync.typedCommand !== 'whoami') {
  throw new Error(`Scene synchronization failed: ${JSON.stringify(sceneSync)}`);
}

const result = await evaluate(`(async () => {
  const frame = document.querySelector('#course-frame');
  const doc = frame.contentDocument;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  for (let index = 0; index < 4; index += 1) {
    doc.querySelector('#complete-lesson').click();
    await wait(index === 3 ? 240 : 50);
  }

  const commands = ['pwd', 'ls -la', 'cd /home/student/projects', 'cat README.md | grep Linux'];
  for (const command of commands) {
    const input = doc.querySelector('#terminal-input');
    input.value = command;
    doc.querySelector('#terminal-form').dispatchEvent(new frame.contentWindow.Event('submit', { bubbles: true, cancelable: true }));
    await wait(40);
  }

  doc.querySelector('#go-to-quiz').click();
  await wait(220);
  [1, 2, 2, 2, 0].forEach((answer, question) => {
    doc.querySelector('input[name="question-' + question + '"][value="' + answer + '"]').checked = true;
  });
  doc.querySelector('#quiz-form').dispatchEvent(new frame.contentWindow.Event('submit', { bubbles: true, cancelable: true }));
  await wait(120);

  return {
    lab: doc.querySelector('#lab-progress-count').textContent,
    quiz: doc.querySelector('#quiz-score strong').textContent,
    courseProgress: document.querySelector('#course-progress-label').textContent,
    missionCount: doc.querySelectorAll('.mission-list li.is-complete').length,
    saved: JSON.parse(localStorage.getItem('sprint-linux-pilot-progress'))
  };
})()`);

if (result.lab !== '4/4' || result.quiz !== '100%' || result.courseProgress !== '100%' || result.missionCount !== 4) {
  throw new Error(`Interactive flow failed: ${JSON.stringify(result)}`);
}

console.log(JSON.stringify({ initial, sceneSync, result }, null, 2));
socket.close();
