(() => {
  const elements = {
    lessonSelect: document.querySelector('#lesson-select'),
    lessonMeta: document.querySelector('#lesson-meta'),
    paceControl: document.querySelector('#pace-control'),
    syncControl: document.querySelector('#sync-control'),
    recordButton: document.querySelector('#record-button'),
    recordLabel: document.querySelector('#record-label'),
    pauseButton: document.querySelector('#pause-button'),
    pauseLabel: document.querySelector('#pause-label'),
    headerStatus: document.querySelector('#header-status'),
    sceneEyebrow: document.querySelector('#scene-eyebrow'),
    sceneTitle: document.querySelector('#scene-title'),
    sceneTrack: document.querySelector('#scene-track'),
    promptText: document.querySelector('#prompt-text'),
    nextPromptText: document.querySelector('#next-prompt-text'),
    timer: document.querySelector('#studio-timer'),
    iframe: document.querySelector('#presentation-preview'),
    timingSource: document.querySelector('#timing-source'),
    noiseToggle: document.querySelector('#noise-cancellation'),
    noiseStatus: document.querySelector('#noise-status'),
    cameraPreview: document.querySelector('#camera-preview'),
    countdown: document.querySelector('#countdown'),
    openPreview: document.querySelector('#open-preview'),
    takeResult: document.querySelector('#take-result'),
    resultAudio: document.querySelector('#result-audio'),
    resultVideo: document.querySelector('#result-video'),
    resultMeta: document.querySelector('#take-result-meta'),
    downloadTake: document.querySelector('#download-take'),
    downloadTiming: document.querySelector('#download-timing'),
    denoiseStatus: document.querySelector('#denoise-status'),
    denoiseButton: document.querySelector('#denoise-button'),
    denoiseStrength: document.querySelector('#denoise-strength'),
    cleanResult: document.querySelector('#clean-result'),
    cleanAudio: document.querySelector('#clean-audio'),
    cleanVideo: document.querySelector('#clean-video'),
    downloadClean: document.querySelector('#download-clean'),
    toast: document.querySelector('#studio-toast')
  };

  const state = {
    content: null,
    lessonIndex: 0,
    sceneIndex: 0,
    duration: 0,
    pace: 1,
    sync: 'auto',
    captureMode: 'audio',
    segments: [],
    status: 'idle',
    recorder: null,
    streams: [],
    chunks: [],
    startedAt: 0,
    elapsed: 0,
    sceneStartedAt: 0,
    animationFrame: 0,
    markers: [],
    externalPreview: null,
    resultUrl: '',
    takeFilename: '',
    takeBlob: null,
    cleanedUrl: '',
    cleanedFilename: '',
    mimeType: '',
    noiseSupported: false,
    noiseRequestedAtStart: false,
    noiseApplied: null,
    denoiseAvailable: false,
    denoiseStrength: 'balanced',
    toastTimer: 0
  };

  const chapterPreviewUrl = 'chapters/02-shell-basics.html?studio=1';

  function currentLesson() {
    return state.content?.lessons[state.lessonIndex];
  }

  function formatTime(seconds, tenths = false) {
    const safe = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(safe / 60);
    const wholeSeconds = Math.floor(safe % 60);
    const decimal = tenths ? `.${Math.floor((safe % 1) * 10)}` : '';
    return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}${decimal}`;
  }

  function showToast(message) {
    window.clearTimeout(state.toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add('is-visible');
    state.toastTimer = window.setTimeout(() => elements.toast.classList.remove('is-visible'), 2600);
  }

  function setStatus(status, label) {
    state.status = status;
    elements.headerStatus.dataset.status = status;
    elements.headerStatus.querySelector('span').textContent = label;
  }

  function postSelection() {
    const message = {
      type: 'sprint-studio-select',
      lesson: state.lessonIndex,
      scene: state.sceneIndex
    };
    elements.iframe.contentWindow?.postMessage(message, window.location.origin);
    if (state.externalPreview && !state.externalPreview.closed) {
      state.externalPreview.postMessage(message, window.location.origin);
    }
  }

  function openPresentationWindow() {
    if (!state.externalPreview || state.externalPreview.closed) {
      state.externalPreview = window.open(chapterPreviewUrl, 'sprint-presentation-preview', 'popup,width=1280,height=720');
    } else {
      state.externalPreview.focus();
    }
    window.setTimeout(postSelection, 500);
    return state.externalPreview;
  }

  function sceneEnd(index) {
    const lesson = currentLesson();
    if (!lesson) return 0;
    return lesson.scenes[index + 1]?.start ?? state.duration;
  }

  function estimatedDuration(lesson) {
    const starts = lesson.scenes.map((scene) => Number(scene.start) || 0);
    const gaps = starts.slice(1).map((start, index) => start - starts[index]).filter((gap) => gap > 0);
    const tail = gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 12;
    return Math.max(1, starts.at(-1) + tail);
  }

  function wordsIn(text) {
    return String(text).trim().split(/\s+/).filter(Boolean).length;
  }

  function segmentTranscript(lesson) {
    const sentences = lesson.transcript.match(/[^.!?…]+(?:[.!?…]+|$)/g)?.map((item) => item.trim()).filter(Boolean) || [lesson.transcript];
    const totalWords = Math.max(1, sentences.reduce((sum, sentence) => sum + wordsIn(sentence), 0));
    const duration = Math.max(state.duration, estimatedDuration(lesson));
    const cuts = lesson.scenes.map((scene, index) => ({
      start: scene.start,
      end: lesson.scenes[index + 1]?.start ?? duration
    }));
    const segments = lesson.scenes.map(() => []);
    let wordPosition = 0;

    sentences.forEach((sentence) => {
      const sentenceWords = wordsIn(sentence);
      const midpoint = (wordPosition + sentenceWords / 2) / totalWords;
      const timePosition = midpoint * duration;
      let sceneIndex = cuts.findIndex((cut) => timePosition >= cut.start && timePosition < cut.end);
      if (sceneIndex < 0) sceneIndex = lesson.scenes.length - 1;
      segments[sceneIndex].push(sentence);
      wordPosition += sentenceWords;
    });

    return segments.map((sentencesForScene, index) => {
      if (sentencesForScene.length) return sentencesForScene.join(' ');
      const scene = lesson.scenes[index];
      return [scene.title, scene.caption || scene.subtitle].filter(Boolean).join('. ');
    });
  }

  function renderPrompt() {
    const text = state.segments[state.sceneIndex] || '';
    const paragraph = document.createElement('p');
    text.split(/\s+/).filter(Boolean).forEach((word, index) => {
      const span = document.createElement('span');
      span.className = 'prompt-word';
      span.dataset.word = String(index);
      span.textContent = `${word} `;
      paragraph.append(span);
    });
    elements.promptText.replaceChildren(paragraph);
    elements.nextPromptText.textContent = state.segments[state.sceneIndex + 1] || 'סיום השיעור';
  }

  function updateWordProgress(progress) {
    const words = [...elements.promptText.querySelectorAll('.prompt-word')];
    if (!words.length) return;
    const current = Math.min(words.length - 1, Math.max(0, Math.floor(progress * words.length)));
    words.forEach((word, index) => {
      word.classList.toggle('is-spoken', index < current);
      word.classList.toggle('is-current', index === current && state.status === 'recording');
    });
  }

  function renderSceneTrack() {
    const lesson = currentLesson();
    elements.sceneTrack.innerHTML = lesson.scenes.map((scene, index) => `
      <button type="button" data-scene="${index}" aria-label="סצנה ${index + 1}: ${scene.title}">
        <i aria-hidden="true"></i><span>${index + 1}</span>
      </button>`).join('');
    elements.sceneTrack.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => selectScene(Number(button.dataset.scene), true));
    });
  }

  function selectScene(index, userInitiated = false) {
    const lesson = currentLesson();
    if (!lesson) return;
    const safeIndex = Math.max(0, Math.min(lesson.scenes.length - 1, index));
    const changed = safeIndex !== state.sceneIndex;
    state.sceneIndex = safeIndex;
    if (changed && state.status === 'recording') {
      state.sceneStartedAt = state.elapsed;
      const existing = state.markers.find((marker) => marker.scene === safeIndex);
      if (!existing) state.markers.push({ scene: safeIndex, start: Number(state.elapsed.toFixed(3)) });
    }

    const scene = lesson.scenes[safeIndex];
    elements.sceneEyebrow.textContent = `סצנה ${safeIndex + 1} מתוך ${lesson.scenes.length}`;
    elements.sceneTitle.textContent = scene.title;
    elements.sceneTrack.querySelectorAll('button').forEach((button, buttonIndex) => {
      button.classList.toggle('is-active', buttonIndex === safeIndex);
      button.classList.toggle('is-past', buttonIndex < safeIndex);
      if (buttonIndex === safeIndex) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    renderPrompt();
    updateWordProgress(0);
    postSelection();

    if (userInitiated && state.status === 'recording' && state.sync === 'auto') {
      showToast('במצב אוטומטי הסצנה תחזור להסתנכרן עם ציר הזמן');
    }
  }

  function updateLessonMeta() {
    const lesson = currentLesson();
    const target = state.duration / state.pace;
    elements.lessonMeta.textContent = `${lesson.scenes.length} סצנות · יעד ${formatTime(target)} · ${wordsIn(lesson.transcript)} מילים`;
  }

  function loadTimingAudio() {
    const lesson = currentLesson();
    state.duration = estimatedDuration(lesson);
    state.segments = segmentTranscript(lesson);
    updateLessonMeta();
    renderPrompt();

    const audioUrl = new URL(lesson.audio, new URL(chapterPreviewUrl, window.location.href));
    elements.timingSource.src = audioUrl.href;
    elements.timingSource.load();
  }

  function renderLesson(index) {
    state.lessonIndex = Math.max(0, Math.min(state.content.lessons.length - 1, index));
    state.sceneIndex = 0;
    const lesson = currentLesson();
    elements.lessonSelect.value = String(state.lessonIndex);
    renderSceneTrack();
    loadTimingAudio();
    selectScene(0);
    elements.takeResult.hidden = true;
  }

  function updatePace(pace) {
    state.pace = pace;
    elements.paceControl.querySelectorAll('button').forEach((button) => {
      const active = Number(button.dataset.pace) === pace;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    updateLessonMeta();
  }

  function updateSync(sync) {
    state.sync = sync;
    elements.syncControl.querySelectorAll('button').forEach((button) => {
      const active = button.dataset.sync === sync;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    showToast(sync === 'auto' ? 'הסצנות יתקדמו לפי הקצב שנבחר' : 'עברו סצנה עם החצים בזמן ההקלטה');
  }

  function selectedCaptureMode() {
    return document.querySelector('input[name="capture-mode"]:checked')?.value || 'audio';
  }

  function noiseRequested() {
    return Boolean(elements.noiseToggle.checked && !elements.noiseToggle.disabled);
  }

  function updateNoiseStatus(stage = 'ready') {
    if (!state.noiseSupported) {
      elements.noiseStatus.textContent = 'הדפדפן הזה אינו מדווח על תמיכה';
      return;
    }
    if (!noiseRequested()) {
      elements.noiseStatus.textContent = 'כבוי — ההקלטה תישאר ללא עיבוד';
      return;
    }
    if (stage === 'verified') {
      elements.noiseStatus.textContent = state.noiseApplied === true
        ? 'פעיל ואומת על ערוץ המיקרופון'
        : 'התבקש, אך הדפדפן לא אישר שהוא פעיל';
      return;
    }
    elements.noiseStatus.textContent = 'עיבוד WebRTC בסיסי יופעל בזמן ההקלטה';
  }

  function detectNoiseSupport() {
    const supported = navigator.mediaDevices?.getSupportedConstraints?.() || {};
    state.noiseSupported = supported.noiseSuppression === true;
    elements.noiseToggle.disabled = !state.noiseSupported;
    if (!state.noiseSupported) elements.noiseToggle.checked = false;
    updateNoiseStatus();
  }

  function verifyMicrophoneProcessing(stream) {
    const track = stream.getAudioTracks()[0];
    if (!track) return;
    if ('contentHint' in track) track.contentHint = 'speech';
    const settings = track.getSettings?.() || {};
    state.noiseApplied = typeof settings.noiseSuppression === 'boolean'
      ? settings.noiseSuppression
      : null;
    updateNoiseStatus('verified');
  }

  function audioConstraints() {
    const processing = noiseRequested();
    return {
      channelCount: 1,
      sampleRate: 48000,
      echoCancellation: processing,
      noiseSuppression: processing,
      autoGainControl: processing
    };
  }

  async function prepareCapture() {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      throw new Error('הדפדפן הזה אינו תומך בהקלטה. מומלץ לפתוח ב־Chrome או Edge דרך localhost.');
    }

    state.captureMode = selectedCaptureMode();
    state.noiseRequestedAtStart = noiseRequested();
    state.noiseApplied = null;
    if (state.captureMode === 'audio') {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(), video: false });
      state.streams = [stream];
      verifyMicrophoneProcessing(stream);
      return stream;
    }

    if (state.captureMode === 'camera') {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints(),
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
      });
      state.streams = [stream];
      verifyMicrophoneProcessing(stream);
      elements.cameraPreview.srcObject = stream;
      elements.cameraPreview.hidden = false;
      return stream;
    }

    openPresentationWindow();
    showToast('בחלון השיתוף בחרו את חלון המצגת שנפתח');
    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 30 } },
      audio: false
    });
    const microphoneStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(), video: false });
    state.streams = [displayStream, microphoneStream];
    verifyMicrophoneProcessing(microphoneStream);
    displayStream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (['recording', 'paused'].includes(state.status)) stopTake();
    });
    return new MediaStream([...displayStream.getVideoTracks(), ...microphoneStream.getAudioTracks()]);
  }

  function bestMimeType(hasVideo) {
    const candidates = hasVideo
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      : ['audio/webm;codecs=opus', 'audio/webm'];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
  }

  function countdown(seconds) {
    return new Promise((resolve) => {
      let remaining = seconds;
      elements.countdown.hidden = false;
      const number = elements.countdown.querySelector('strong');
      number.textContent = String(remaining);
      const interval = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          window.clearInterval(interval);
          elements.countdown.hidden = true;
          resolve();
        } else {
          number.textContent = String(remaining);
        }
      }, 1000);
    });
  }

  function lockControls(locked) {
    elements.lessonSelect.disabled = locked;
    document.querySelectorAll('input[name="capture-mode"]').forEach((input) => { input.disabled = locked; });
    elements.paceControl.querySelectorAll('button').forEach((button) => { button.disabled = locked; });
    elements.syncControl.querySelectorAll('button').forEach((button) => { button.disabled = locked; });
    elements.noiseToggle.disabled = locked || !state.noiseSupported;
  }

  function resetResult() {
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = '';
    if (state.cleanedUrl) URL.revokeObjectURL(state.cleanedUrl);
    state.cleanedUrl = '';
    state.cleanedFilename = '';
    state.takeBlob = null;
    elements.resultAudio.removeAttribute('src');
    elements.resultVideo.removeAttribute('src');
    elements.resultAudio.hidden = true;
    elements.resultVideo.hidden = true;
    elements.takeResult.hidden = true;
    elements.denoiseButton.disabled = true;
    elements.denoiseButton.classList.remove('is-processing');
    elements.denoiseButton.textContent = 'ניקוי מתקדם';
    elements.cleanAudio.removeAttribute('src');
    elements.cleanVideo.removeAttribute('src');
    elements.cleanAudio.hidden = true;
    elements.cleanVideo.hidden = true;
    elements.cleanResult.hidden = true;
  }

  async function startTake() {
    if (!state.content || !['idle', 'done'].includes(state.status)) return;
    resetResult();
    setStatus('preparing', 'מכין מיקרופון…');
    elements.recordButton.disabled = true;
    lockControls(true);

    try {
      const stream = await prepareCapture();
      await countdown(3);
      state.chunks = [];
      state.elapsed = 0;
      state.sceneStartedAt = 0;
      state.markers = [{ scene: 0, start: 0 }];
      selectScene(0);

      state.mimeType = bestMimeType(state.captureMode !== 'audio');
      const options = state.mimeType ? { mimeType: state.mimeType } : {};
      if (state.captureMode !== 'audio') options.videoBitsPerSecond = 6_000_000;
      else options.audioBitsPerSecond = 192_000;
      state.recorder = new MediaRecorder(stream, options);
      state.recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) state.chunks.push(event.data);
      });
      state.recorder.addEventListener('stop', finalizeTake, { once: true });
      state.recorder.start(500);
      state.startedAt = performance.now();
      setStatus('recording', 'מקליט עכשיו');
      elements.recordButton.disabled = false;
      elements.recordButton.classList.add('is-stopping');
      elements.recordLabel.textContent = 'עצירת הטייק';
      elements.pauseButton.disabled = false;
      elements.pauseLabel.textContent = 'השהיה';
      tick();
    } catch (error) {
      stopStreams();
      lockControls(false);
      elements.recordButton.disabled = false;
      setStatus('idle', 'מוכן לטייק חדש');
      const denied = error?.name === 'NotAllowedError';
      showToast(denied ? 'הגישה למיקרופון, למצלמה או למסך לא אושרה' : String(error.message || error));
    }
  }

  function currentElapsed() {
    if (state.status !== 'recording') return state.elapsed;
    return Math.max(0, (performance.now() - state.startedAt) / 1000);
  }

  function tick() {
    if (state.status !== 'recording') return;
    state.elapsed = currentElapsed();
    elements.timer.textContent = formatTime(state.elapsed, true);
    const lesson = currentLesson();

    if (state.sync === 'auto') {
      const presentationTime = state.elapsed * state.pace;
      let sceneIndex = 0;
      lesson.scenes.forEach((scene, index) => {
        if (presentationTime >= scene.start) sceneIndex = index;
      });
      if (sceneIndex !== state.sceneIndex) selectScene(sceneIndex);
      const start = lesson.scenes[state.sceneIndex].start / state.pace;
      const end = sceneEnd(state.sceneIndex) / state.pace;
      updateWordProgress((state.elapsed - start) / Math.max(0.1, end - start));
      if (state.elapsed >= state.duration / state.pace) {
        stopTake();
        return;
      }
    } else {
      const suggestedDuration = (sceneEnd(state.sceneIndex) - lesson.scenes[state.sceneIndex].start) / state.pace;
      updateWordProgress((state.elapsed - state.sceneStartedAt) / Math.max(0.1, suggestedDuration));
    }

    state.animationFrame = requestAnimationFrame(tick);
  }

  function togglePause() {
    if (state.status === 'recording') {
      state.elapsed = currentElapsed();
      state.recorder?.pause();
      cancelAnimationFrame(state.animationFrame);
      setStatus('paused', `מושהה ב־${formatTime(state.elapsed)}`);
      elements.pauseLabel.textContent = 'המשך';
      return;
    }
    if (state.status === 'paused') {
      state.recorder?.resume();
      state.startedAt = performance.now() - state.elapsed * 1000;
      setStatus('recording', 'מקליט עכשיו');
      elements.pauseLabel.textContent = 'השהיה';
      tick();
    }
  }

  function stopTake() {
    if (!['recording', 'paused'].includes(state.status)) return;
    if (state.status === 'recording') state.elapsed = currentElapsed();
    cancelAnimationFrame(state.animationFrame);
    setStatus('processing', 'מסיים ושומר את הטייק…');
    elements.recordButton.disabled = true;
    elements.pauseButton.disabled = true;
    if (state.recorder && state.recorder.state !== 'inactive') state.recorder.stop();
  }

  function stopStreams() {
    state.streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    state.streams = [];
    elements.cameraPreview.srcObject = null;
    elements.cameraPreview.hidden = true;
  }

  function takeExtension() {
    return state.captureMode === 'audio' ? 'webm' : 'webm';
  }

  function finalizeTake() {
    const blob = new Blob(state.chunks, { type: state.mimeType || state.recorder?.mimeType || 'application/octet-stream' });
    state.takeBlob = blob;
    state.resultUrl = URL.createObjectURL(blob);
    const lesson = currentLesson();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    state.takeFilename = `${lesson.id}-take-${timestamp}.${takeExtension()}`;
    elements.downloadTake.href = state.resultUrl;
    elements.downloadTake.download = state.takeFilename;

    const hasVideo = state.captureMode !== 'audio';
    elements.resultAudio.hidden = hasVideo;
    elements.resultVideo.hidden = !hasVideo;
    const player = hasVideo ? elements.resultVideo : elements.resultAudio;
    player.src = state.resultUrl;
    const noiseLabel = state.noiseApplied === true ? ' · ניקוי רעשים מקומי' : '';
    elements.resultMeta.textContent = `${formatTime(state.elapsed)} · ${state.markers.length} נקודות סנכרון · ${state.captureMode === 'audio' ? 'קול' : 'וידאו'} WebM${noiseLabel}`;
    elements.takeResult.hidden = false;
    elements.denoiseButton.disabled = !state.denoiseAvailable;
    stopStreams();
    lockControls(false);
    elements.recordButton.disabled = false;
    elements.recordButton.classList.remove('is-stopping');
    elements.recordLabel.textContent = 'טייק נוסף';
    elements.pauseLabel.textContent = 'השהיה';
    elements.timer.textContent = formatTime(state.elapsed, true);
    updateWordProgress(1);
    setStatus('done', 'הטייק מוכן להורדה');
    state.status = 'done';
    elements.takeResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    setDenoiseStrength('balanced');
    if (state.denoiseAvailable) {
      elements.denoiseStatus.textContent = 'הטייק נשמר · מתחיל ניקוי מאוזן אוטומטי';
      window.setTimeout(() => denoiseTake(true), 120);
    } else {
      elements.denoiseStatus.textContent = 'ניקוי אוטומטי ממתין להפעלת scripts/studio_server.py';
    }
  }

  async function checkDenoiseEngine() {
    try {
      const response = await fetch('/api/denoise/status', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const status = await response.json();
      state.denoiseAvailable = status.available === true;
      elements.denoiseStatus.textContent = state.denoiseAvailable
        ? `${status.engine} v${status.version} · ניקוי מאוזן יופעל אוטומטית`
        : 'המנוע המקומי אינו מותקן במלואו';
    } catch {
      state.denoiseAvailable = false;
      elements.denoiseStatus.textContent = 'יש להפעיל דרך scripts/studio_server.py';
    }
    elements.denoiseButton.disabled = !state.denoiseAvailable || !state.takeBlob;
  }

  function setDenoiseStrength(strength) {
    state.denoiseStrength = strength;
    elements.denoiseStrength.querySelectorAll('button').forEach((item) => {
      const active = item.dataset.strength === strength;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-pressed', String(active));
    });
  }

  async function denoiseTake(automatic = false) {
    if (!state.takeBlob || !state.denoiseAvailable) return;
    const strengthLabels = {
      gentle: 'עדינה',
      balanced: 'מאוזנת',
      strong: 'חזקה'
    };
    const strengthLabel = strengthLabels[state.denoiseStrength] || state.denoiseStrength;
    elements.denoiseButton.disabled = true;
    elements.denoiseButton.classList.add('is-processing');
    elements.denoiseButton.textContent = automatic ? 'ניקוי אוטומטי…' : 'מנקה רעשים…';
    elements.denoiseStatus.textContent = `DeepFilterNet מנקה את הטייק בעוצמה ${strengthLabel} במחשב הזה`;

    try {
      const response = await fetch('/api/denoise', {
        method: 'POST',
        headers: {
          'Content-Type': state.takeBlob.type || 'application/octet-stream',
          'X-Capture-Mode': state.captureMode,
          'X-Lesson-Id': currentLesson().id,
          'X-Denoise-Strength': state.denoiseStrength
        },
        body: state.takeBlob
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(detail.error || `HTTP ${response.status}`);
      }

      const cleanBlob = await response.blob();
      if (state.cleanedUrl) URL.revokeObjectURL(state.cleanedUrl);
      state.cleanedUrl = URL.createObjectURL(cleanBlob);
      state.cleanedFilename = response.headers.get('X-Output-Filename') || `${currentLesson().id}-clean.${state.captureMode === 'audio' ? 'mp3' : 'webm'}`;
      const hasVideo = cleanBlob.type.startsWith('video/');
      elements.cleanAudio.hidden = hasVideo;
      elements.cleanVideo.hidden = !hasVideo;
      const player = hasVideo ? elements.cleanVideo : elements.cleanAudio;
      player.src = state.cleanedUrl;
      elements.downloadClean.href = state.cleanedUrl;
      elements.downloadClean.download = state.cleanedFilename;
      elements.cleanResult.hidden = false;
      elements.denoiseStatus.textContent = `הניקוי ${automatic ? 'האוטומטי ' : ''}הסתיים · עוצמה ${strengthLabel}`;
      showToast(automatic ? 'הניקוי האוטומטי הסתיים — הגרסה הנקייה מוכנה' : 'הניקוי הסתיים — הגרסה הנקייה מוכנה');
      elements.cleanResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      elements.denoiseStatus.textContent = 'ניקוי הטייק נכשל';
      showToast(String(error.message || error));
    } finally {
      elements.denoiseButton.disabled = !state.denoiseAvailable;
      elements.denoiseButton.classList.remove('is-processing');
      elements.denoiseButton.textContent = 'ניקוי מחדש';
    }
  }

  function downloadTimingManifest() {
    const lesson = currentLesson();
    const manifest = {
      version: 1,
      chapter: state.content.id,
      lesson: lesson.id,
      recording: state.takeFilename,
      recordedAt: new Date().toISOString(),
      duration: Number(state.elapsed.toFixed(3)),
      pace: state.pace,
      syncMode: state.sync,
      noiseCancellation: {
        requested: state.noiseRequestedAtStart,
        applied: state.noiseApplied
      },
      deepFilterNet: {
        processed: Boolean(state.cleanedUrl),
        strength: state.cleanedUrl ? state.denoiseStrength : null,
        output: state.cleanedFilename || null
      },
      scenes: lesson.scenes.map((scene, index) => ({
        index,
        title: scene.title,
        suggestedStart: Number((scene.start / state.pace).toFixed(3)),
        recordedStart: state.markers.find((marker) => marker.scene === index)?.start ?? null
      }))
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${lesson.id}-timing.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleSceneShortcut(direction) {
    if (!state.content) return;
    if (state.status === 'recording' && state.sync !== 'manual') return;
    selectScene(state.sceneIndex + direction, true);
  }

  async function loadContent() {
    try {
      const response = await fetch('content/chapter-02.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      state.content = await response.json();
      elements.lessonSelect.innerHTML = state.content.lessons.map((lesson, index) =>
        `<option value="${index}">${index + 1}. ${lesson.title}</option>`
      ).join('');
      renderLesson(0);
      detectNoiseSupport();
      checkDenoiseEngine();
      setStatus('idle', 'מוכן לטייק חדש');
    } catch (error) {
      elements.lessonMeta.textContent = 'לא ניתן לטעון את התוכן. יש לפתוח דרך שרת מקומי.';
      setStatus('error', 'שגיאה בטעינת התוכן');
    }
  }

  elements.timingSource.addEventListener('loadedmetadata', () => {
    if (!Number.isFinite(elements.timingSource.duration)) return;
    state.duration = elements.timingSource.duration;
    state.segments = segmentTranscript(currentLesson());
    updateLessonMeta();
    renderPrompt();
  });

  elements.iframe.addEventListener('load', postSelection);
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.data?.type !== 'sprint-studio-ready') return;
    postSelection();
  });

  elements.lessonSelect.addEventListener('change', () => renderLesson(Number(elements.lessonSelect.value)));
  elements.paceControl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-pace]');
    if (button) updatePace(Number(button.dataset.pace));
  });
  elements.syncControl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-sync]');
    if (button) updateSync(button.dataset.sync);
  });
  document.querySelectorAll('input[name="capture-mode"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.checked && input.value === 'screen') showToast('מומלץ לפתוח את חלון המצגת לפני ההקלטה');
    });
  });
  elements.noiseToggle.addEventListener('change', () => {
    state.noiseApplied = null;
    updateNoiseStatus();
    showToast(elements.noiseToggle.checked ? 'ניקוי הרעשים המקומי יופעל בטייק הבא' : 'הטייק הבא יוקלט ללא עיבוד רעשים');
  });
  elements.recordButton.addEventListener('click', () => {
    if (['recording', 'paused'].includes(state.status)) stopTake();
    else startTake();
  });
  elements.pauseButton.addEventListener('click', togglePause);
  elements.openPreview.addEventListener('click', openPresentationWindow);
  elements.downloadTiming.addEventListener('click', downloadTimingManifest);
  elements.denoiseStrength.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-strength]');
    if (!button) return;
    setDenoiseStrength(button.dataset.strength);
  });
  elements.denoiseButton.addEventListener('click', () => denoiseTake(false));

  document.addEventListener('keydown', (event) => {
    const tag = event.target.tagName;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(tag)) return;
    if (event.code === 'Space' && ['recording', 'paused'].includes(state.status)) {
      event.preventDefault();
      togglePause();
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      handleSceneShortcut(1);
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      handleSceneShortcut(-1);
    }
  });

  window.addEventListener('beforeunload', stopStreams);
  loadContent();
})();
