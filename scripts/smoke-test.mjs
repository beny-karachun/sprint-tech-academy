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
await evaluate(`localStorage.removeItem('sprint-linux-pilot-progress')`);
await cdp('Page.reload', { ignoreCache: true });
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
  const contentUrl = new URL(doc.body.dataset.content, frame.contentWindow.location.href);
  const chapterContent = await frame.contentWindow.fetch(contentUrl, { cache: 'no-store' }).then((response) => response.json());
  const lesson = chapterContent.lessons[0];
  let sceneStarts = lesson.scenes.map((scene) => Number(scene.start) || 0);
  try {
    const overridesUrl = new URL('../content/studio-audio-overrides.json', frame.contentWindow.location.href);
    const overrides = await frame.contentWindow.fetch(overridesUrl, { cache: 'no-store' }).then((response) => response.json());
    const publishedStarts = overrides.lessons?.[chapterContent.id + '::' + lesson.id]?.sceneStarts;
    if (Array.isArray(publishedStarts) && publishedStarts.length === sceneStarts.length) sceneStarts = publishedStarts;
  } catch {
    // The original scene starts remain valid when no studio override exists.
  }
  if (audio.readyState === 0) {
    await new Promise((resolve) => audio.addEventListener('loadedmetadata', resolve, { once: true }));
  }
  const tick = (time) => {
    audio.currentTime = time;
    audio.dispatchEvent(new frame.contentWindow.Event('timeupdate'));
    return doc.querySelector('#lesson-visual').dataset.sceneType;
  };
  const atSecondScene = tick(Number(sceneStarts[1]) + 0.1);
  const atThirdScene = tick(Number(sceneStarts[2]) + 0.1);
  doc.querySelector('#scene-navigation button[data-scene="4"]').click();
  const clickedScene = doc.querySelector('#lesson-visual').dataset.sceneType;
  const typedCommand = doc.querySelector('.live-typing')?.textContent;
  tick(0);
  return {
    atSecondScene,
    atThirdScene,
    expectedSecondScene: lesson.scenes[1].type,
    expectedThirdScene: lesson.scenes[2].type,
    clickedScene,
    typedCommand,
    currentLabel: doc.querySelector('#scene-count').textContent
  };
})()`);

if (sceneSync.atSecondScene !== sceneSync.expectedSecondScene
  || sceneSync.atThirdScene !== sceneSync.expectedThirdScene
  || sceneSync.clickedScene !== 'terminal'
  || sceneSync.typedCommand !== 'whoami') {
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

  const commands = [
    'whoami',
    'pwd',
    'ls -la',
    'cd projects',
    'pwd',
    'cat README.md',
    'grep Linux README.md',
    'cat README.md | grep Linux',
    'cat README.md | grep Linux | wc -l',
    'echo READY > status.txt',
    'echo DONE >> status.txt',
    'cat status.txt',
    'ls --help',
    'cd ..',
    'cd /home/student/projects',
    'cd ~'
  ];
  for (const command of commands) {
    const input = doc.querySelector('#terminal-input');
    input.value = command;
    doc.querySelector('#terminal-form').dispatchEvent(new frame.contentWindow.Event('submit', { bubbles: true, cancelable: true }));
    await wait(40);
  }

  doc.querySelector('#go-to-quiz').click();
  await wait(220);
  const contentUrl = new URL(doc.body.dataset.content, frame.contentWindow.location.href);
  const chapterContent = await frame.contentWindow.fetch(contentUrl, { cache: 'no-store' }).then((response) => response.json());
  chapterContent.quiz.forEach((item, question) => {
    doc.querySelector('input[name="question-' + question + '"][value="' + item.correct + '"]').click();
  });
  const immediateFeedback = doc.querySelectorAll('.question-card[data-answered="true"] .answer-feedback:not([hidden])').length;
  doc.querySelector('#quiz-form').dispatchEvent(new frame.contentWindow.Event('submit', { bubbles: true, cancelable: true }));
  await wait(120);
  doc.querySelector('#go-to-summary').click();
  await wait(80);
  doc.querySelector('#complete-summary').click();
  await wait(120);

  return {
    lab: doc.querySelector('#lab-progress-count').textContent,
    quiz: doc.querySelector('#quiz-score strong').textContent,
    courseProgress: document.querySelector('#course-progress-label').textContent,
    missionCount: doc.querySelectorAll('.mission-list li.is-complete').length,
    immediateFeedback,
    summaryComplete: doc.querySelector('#complete-summary').classList.contains('is-complete'),
    saved: JSON.parse(localStorage.getItem('sprint-linux-pilot-progress'))
  };
})()`);

if (result.lab !== '16/16'
  || result.quiz !== '100%'
  || result.courseProgress !== '100%'
  || result.missionCount !== 16
  || result.immediateFeedback !== 16
  || !result.summaryComplete) {
  throw new Error(`Interactive flow failed: ${JSON.stringify(result)}`);
}

console.log(JSON.stringify({ initial, sceneSync, result }, null, 2));
socket.close();
