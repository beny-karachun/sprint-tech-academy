#!/usr/bin/env node

const cdpPort = process.env.SPRINT_CDP_PORT || '9222';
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

async function evaluate(expression, awaitPromise = true) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function chapterSnapshot() {
  return evaluate(`(() => {
    const doc = document.querySelector('#course-frame').contentDocument;
    return {
      title: doc.querySelector('#lesson-title')?.textContent,
      lessonCount: doc.querySelectorAll('.path-step[data-panel="lesson"]').length,
      sceneCount: doc.querySelectorAll('#scene-navigation button').length,
      initialSceneType: doc.querySelector('#lesson-visual')?.dataset.sceneType,
      missionCount: doc.querySelectorAll('[data-mission]').length,
      quizCount: doc.querySelectorAll('.question-card').length,
      summaryPresent: Boolean(doc.querySelector('#summary-panel')),
      logoPresent: Boolean(doc.querySelector('.slide-brand img')),
      audioSource: doc.querySelector('#lesson-audio')?.getAttribute('src') || null,
      audioPlayerHidden: doc.querySelector('#audio-player')?.hidden,
      audioSourceLabel: doc.querySelector('#audio-source-label')?.textContent
    };
  })()`);
}

async function verifyStudioAudioAvailability() {
  const result = await evaluate(`(async () => {
    const frame = document.querySelector('#course-frame');
    const doc = frame.contentDocument;
    const contentUrl = new URL(doc.body.dataset.content, frame.contentWindow.location.href);
    const chapterContent = await frame.contentWindow.fetch(contentUrl, { cache: 'no-store' }).then((response) => response.json());
    const overridesUrl = new URL('../content/studio-audio-overrides.json', frame.contentWindow.location.href);
    const overrides = await frame.contentWindow.fetch(overridesUrl, { cache: 'no-store' }).then((response) => response.json());
    const lesson = chapterContent.lessons[0];
    const published = overrides.lessons?.[chapterContent.id + '::' + lesson.id];
    const audio = doc.querySelector('#lesson-audio');
    const sceneEntries = Object.entries(published?.scenes || {});
    const videoEntry = sceneEntries.find(([, scene]) => scene?.video);
    let mode = 'none';
    let expectedPath = null;
    let expectedVideoPath = null;
    let sceneIndex = null;
    if (published?.audio) {
      mode = 'continuous';
      expectedPath = new URL(published.audio, overridesUrl).pathname;
      if (videoEntry) {
        sceneIndex = Number(videoEntry[0]);
        expectedVideoPath = new URL(videoEntry[1].video, overridesUrl).pathname;
        doc.querySelector('#scene-navigation button[data-scene="' + sceneIndex + '"]').click();
      }
    } else if (sceneEntries.length) {
      mode = 'partial';
      const selectedEntry = videoEntry || sceneEntries[0];
      sceneIndex = Number(selectedEntry[0]);
      expectedPath = new URL(selectedEntry[1].audio, overridesUrl).pathname;
      if (selectedEntry[1].video) expectedVideoPath = new URL(selectedEntry[1].video, overridesUrl).pathname;
      doc.querySelector('#scene-navigation button[data-scene="' + sceneIndex + '"]').click();
    }
    if (mode !== 'none' && audio.readyState === 0) {
      await new Promise((resolve, reject) => {
        audio.addEventListener('loadedmetadata', resolve, { once: true });
        audio.addEventListener('error', () => reject(new Error('Published studio audio did not load')), { once: true });
      });
    }
    const video = doc.querySelector('.scene-recording-video');
    let videoFrame = null;
    if (video) {
      if (video.readyState < 2) {
        await new Promise((resolve, reject) => {
          const timeout = frame.contentWindow.setTimeout(resolve, 5000);
          video.addEventListener('loadeddata', () => {
            frame.contentWindow.clearTimeout(timeout);
            resolve();
          }, { once: true });
          video.addEventListener('error', () => reject(new Error('Published studio video did not load')), { once: true });
        });
      }
      const target = Math.min(2, Math.max(0, (video.duration || 0) - 0.05));
      if (target > 0 && Math.abs(video.currentTime - target) > 0.05) {
        await new Promise((resolve) => {
          const timeout = frame.contentWindow.setTimeout(resolve, 3000);
          video.addEventListener('seeked', () => {
            frame.contentWindow.clearTimeout(timeout);
            resolve();
          }, { once: true });
          video.currentTime = target;
        });
      }
      const canvas = doc.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaquePixels = 0;
      let coloredPixels = 0;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if (pixels[offset + 3] > 16) opaquePixels += 1;
        if (pixels[offset + 3] > 16 && pixels[offset] + pixels[offset + 1] + pixels[offset + 2] > 30) coloredPixels += 1;
      }
      videoFrame = {
        readyState: video.readyState,
        networkState: video.networkState,
        errorCode: video.error?.code || null,
        errorMessage: video.error?.message || null,
        width: video.videoWidth,
        height: video.videoHeight,
        duration: video.duration,
        currentTime: video.currentTime,
        opaquePixels,
        coloredPixels
      };
    }
    return {
      mode,
      sceneIndex,
      expectedPath,
      expectedVideoPath,
      source: audio.getAttribute('src') || null,
      videoSource: doc.querySelector('.scene-recording-video')?.getAttribute('src') || null,
      videoMuted: doc.querySelector('.scene-recording-video')?.muted ?? null,
      videoFrame,
      playerHidden: doc.querySelector('#audio-player').hidden,
      label: doc.querySelector('#audio-source-label').textContent,
      duration: audio.duration || 0
    };
  })()`);
  if (result.mode === 'none') {
    if (!result.playerHidden || result.source !== null) throw new Error(`Silent lesson audio state failed: ${JSON.stringify(result)}`);
  } else if (result.playerHidden
    || !result.source?.includes(result.expectedPath)
    || !(result.duration > 0)
    || (result.expectedVideoPath && (!result.videoSource?.includes(result.expectedVideoPath)
      || result.videoMuted !== true
      || !result.videoFrame
      || result.videoFrame.coloredPixels < 100))
    || (result.mode === 'partial' && !result.label.includes('הקלטת שקופית'))
    || (result.mode === 'continuous' && result.label !== 'הקלטת האולפן')) {
    throw new Error(`Studio audio availability failed: ${JSON.stringify(result)}`);
  }
  return result;
}

async function verifySceneNavigation(sceneIndex, expectedType, expectedCommand) {
  const result = await evaluate(`(() => {
    const doc = document.querySelector('#course-frame').contentDocument;
    doc.querySelector('#scene-navigation button[data-scene="${sceneIndex}"]').click();
    return {
      type: doc.querySelector('#lesson-visual').dataset.sceneType,
      command: doc.querySelector('.live-typing')?.textContent || '',
      label: doc.querySelector('#scene-count').textContent
    };
  })()`);
  if (result.type !== expectedType || result.command !== expectedCommand) {
    throw new Error(`Scene navigation failed: ${JSON.stringify(result)}`);
  }
  return result;
}

async function verifyAudioSceneSync(sceneIndex, expectedType, expectedCommand) {
  const result = await evaluate(`(async () => {
    const frame = document.querySelector('#course-frame');
    const doc = frame.contentDocument;
    const audio = doc.querySelector('#lesson-audio');
    const contentUrl = new URL(doc.body.dataset.content, frame.contentWindow.location.href);
    const chapterContent = await frame.contentWindow.fetch(contentUrl, { cache: 'no-store' }).then((response) => response.json());
    const lesson = chapterContent.lessons[0];
    let starts = lesson.scenes.map((scene) => Number(scene.start) || 0);
    try {
      const overridesUrl = new URL('../content/studio-audio-overrides.json', frame.contentWindow.location.href);
      const overrides = await frame.contentWindow.fetch(overridesUrl, { cache: 'no-store' }).then((response) => response.json());
      const published = overrides.lessons?.[chapterContent.id + '::' + lesson.id]?.sceneStarts;
      if (Array.isArray(published) && published.length === starts.length) starts = published;
    } catch {
      // Fallback narration timings remain active.
    }
    if (audio.readyState === 0) {
      await new Promise((resolve, reject) => {
        audio.addEventListener('loadedmetadata', resolve, { once: true });
        audio.addEventListener('error', () => reject(new Error('Audio metadata did not load')), { once: true });
      });
    }
    const targetTime = starts[${sceneIndex}] + 0.1;
    if (!audio.seekable.length || audio.seekable.end(audio.seekable.length - 1) < targetTime) {
      await new Promise((resolve) => {
        const startedAt = performance.now();
        const checkSeekable = () => {
          if ((audio.seekable.length && audio.seekable.end(audio.seekable.length - 1) >= targetTime)
            || performance.now() - startedAt >= 5000) {
            resolve();
          } else {
            frame.contentWindow.setTimeout(checkSeekable, 50);
          }
        };
        checkSeekable();
      });
    }
    await new Promise((resolve) => {
      const timeout = frame.contentWindow.setTimeout(resolve, 1000);
      audio.addEventListener('seeked', () => {
        frame.contentWindow.clearTimeout(timeout);
        resolve();
      }, { once: true });
      audio.currentTime = targetTime;
    });
    audio.dispatchEvent(new frame.contentWindow.Event('timeupdate'));
    return {
      type: doc.querySelector('#lesson-visual').dataset.sceneType,
      command: doc.querySelector('.live-typing')?.textContent || '',
      source: audio.getAttribute('src'),
      readyState: audio.readyState,
      seekable: audio.seekable.length ? [audio.seekable.start(0), audio.seekable.end(0)] : [],
      targetTime,
      currentTime: audio.currentTime,
      duration: audio.duration
    };
  })()`);
  if (result.type !== expectedType || result.command !== expectedCommand || !(result.duration > result.currentTime)) {
    throw new Error(`Audio scene synchronization failed: ${JSON.stringify(result)}`);
  }
  return result;
}

async function completeChapter({ lessonCount, commands, storageKey }) {
  return evaluate(`(async () => {
    const frame = document.querySelector('#course-frame');
    const doc = frame.contentDocument;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const lessonCount = ${lessonCount};
    const commands = ${JSON.stringify(commands)};

    for (let index = 0; index < lessonCount; index += 1) {
      doc.querySelector('#complete-lesson').click();
      await wait(index === lessonCount - 1 ? 240 : 35);
    }

    for (const command of commands) {
      const input = doc.querySelector('#terminal-input');
      input.value = command;
      doc.querySelector('#terminal-form').dispatchEvent(new frame.contentWindow.Event('submit', { bubbles: true, cancelable: true }));
      await wait(25);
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
    await wait(100);
    doc.querySelector('#go-to-summary').click();
    await wait(220);
    doc.querySelector('#complete-summary').click();
    await wait(120);

    return {
      lab: doc.querySelector('#lab-progress-count').textContent,
      quiz: doc.querySelector('#quiz-score strong').textContent,
      courseProgress: document.querySelector('#course-progress-label').textContent,
      completedMissions: doc.querySelectorAll('.mission-list li.is-complete').length,
      immediateFeedback,
      summaryComplete: doc.querySelector('#complete-summary').classList.contains('is-complete'),
      saved: JSON.parse(localStorage.getItem('${storageKey}'))
    };
  })()`);
}

function assertChapterResult(result, expectedCourseProgress) {
  if (result.lab !== '16/16'
    || result.quiz !== '100%'
    || result.courseProgress !== expectedCourseProgress
    || result.completedMissions !== 16
    || result.immediateFeedback !== 16
    || !result.summaryComplete
    || result.saved?.percent !== 100) {
    throw new Error(`Interactive flow failed: ${JSON.stringify(result)}`);
  }
}

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Page.navigate', { url: baseUrl });
await wait(1500);
await evaluate(`[
  'sprint-linux-progress-chapter-01',
  'sprint-linux-progress-chapter-02',
  'sprint-linux-pilot-progress'
].forEach((key) => localStorage.removeItem(key))`);
await cdp('Page.reload', { ignoreCache: true });
await wait(1500);

const chapter01Initial = await chapterSnapshot();
if (chapter01Initial.title !== 'מהו Linux — ומה הוא לא'
  || chapter01Initial.lessonCount !== 8
  || chapter01Initial.sceneCount !== 6
  || chapter01Initial.initialSceneType !== 'title'
  || chapter01Initial.missionCount !== 16
  || chapter01Initial.quizCount !== 16
  || !chapter01Initial.summaryPresent
  || !chapter01Initial.logoPresent) {
  throw new Error(`Chapter 01 initial state failed: ${JSON.stringify(chapter01Initial)}`);
}

const chapter01AudioAvailability = await verifyStudioAudioAvailability();
const chapter01Scene = await verifySceneNavigation(4, 'terminal', 'uname -s');
const chapter01Result = await completeChapter({
  lessonCount: 8,
  storageKey: 'sprint-linux-progress-chapter-01',
  commands: [
    'uname -s', 'uname -m', 'cat /etc/os-release', 'hostnamectl',
    'whoami', 'pwd', 'echo $SHELL', 'free -h', 'df -h',
    'ip -brief address', 'ping -c 1 1.1.1', 'systemctl is-system-running',
    'sudo apt update', 'sudo apt upgrade -y', 'sudo apt install -y curl',
    'curl --version'
  ]
});
assertChapterResult(chapter01Result, '50%');

await evaluate(`document.querySelector('[data-chapter-id="chapter-02"]').click()`);
await wait(1300);
const chapter02Initial = await chapterSnapshot();
if (chapter02Initial.title !== 'מהו Shell?'
  || chapter02Initial.lessonCount !== 4
  || chapter02Initial.sceneCount !== 6
  || chapter02Initial.initialSceneType !== 'title'
  || chapter02Initial.missionCount !== 16
  || chapter02Initial.quizCount !== 16
  || chapter02Initial.audioPlayerHidden
  || !chapter02Initial.audioSource?.includes('/audio/studio/')
  || chapter02Initial.audioSourceLabel !== 'הקלטת האולפן') {
  throw new Error(`Chapter 02 initial state failed after navigation: ${JSON.stringify(chapter02Initial)}`);
}

const chapter02Scene = await verifySceneNavigation(4, 'terminal', 'whoami');
const chapter02AudioSync = await verifyAudioSceneSync(4, 'terminal', 'whoami');
const chapter02Result = await completeChapter({
  lessonCount: 4,
  storageKey: 'sprint-linux-progress-chapter-02',
  commands: [
    'whoami', 'pwd', 'ls -la', 'cd projects', 'pwd', 'cat README.md',
    'grep Linux README.md', 'cat README.md | grep Linux',
    'cat README.md | grep Linux | wc -l', 'echo READY > status.txt',
    'echo DONE >> status.txt', 'cat status.txt', 'ls --help', 'cd ..',
    'cd /home/student/projects', 'cd ~'
  ]
});
assertChapterResult(chapter02Result, '100%');

console.log(JSON.stringify({
  chapter01: { initial: chapter01Initial, audioAvailability: chapter01AudioAvailability, scene: chapter01Scene, result: chapter01Result },
  chapter02: { initial: chapter02Initial, scene: chapter02Scene, audioSync: chapter02AudioSync, result: chapter02Result }
}, null, 2));
socket.close();
