(() => {
  const studioPreview = new URLSearchParams(window.location.search).get('studio') === '1';
  if (studioPreview) document.body.classList.add('is-studio-preview');

  const legacyStorageKey = 'sprint-linux-pilot-progress';
  let storageKey = document.body.dataset.progressKey || legacyStorageKey;
  const contentPath = document.body.dataset.content;
  const panelMap = {
    lesson: document.querySelector('#lesson-panel'),
    lab: document.querySelector('#lab-panel'),
    quiz: document.querySelector('#quiz-panel'),
    summary: document.querySelector('#summary-panel')
  };

  const elements = {
    pathSteps: [...document.querySelectorAll('.path-step')],
    lessonCount: document.querySelector('#lesson-count'),
    sceneCount: document.querySelector('#scene-count'),
    sceneNavigation: document.querySelector('#scene-navigation'),
    lessonVisual: document.querySelector('#lesson-visual'),
    lessonStage: document.querySelector('.lesson-stage'),
    stageFullscreen: document.querySelector('#stage-fullscreen'),
    lessonType: document.querySelector('#lesson-type'),
    lessonTitle: document.querySelector('#lesson-title'),
    lessonSummary: document.querySelector('#lesson-summary'),
    keyPoints: document.querySelector('#key-points'),
    transcript: document.querySelector('#lesson-transcript'),
    previous: document.querySelector('#previous-lesson'),
    complete: document.querySelector('#complete-lesson'),
    completeLabel: document.querySelector('#complete-label'),
    audio: document.querySelector('#lesson-audio'),
    audioPlayer: document.querySelector('#audio-player'),
    audioToggle: document.querySelector('#audio-toggle'),
    audioSeek: document.querySelector('#audio-seek'),
    audioCurrent: document.querySelector('#audio-current'),
    audioDuration: document.querySelector('#audio-duration'),
    audioSpeed: document.querySelector('#audio-speed'),
    audioSourceLabel: document.querySelector('#audio-source-label'),
    missionList: document.querySelector('#mission-list'),
    labCount: document.querySelector('#lab-progress-count'),
    labKicker: document.querySelector('#lab-kicker'),
    labTitle: document.querySelector('#lab-title'),
    labDescription: document.querySelector('#lab-description'),
    missionSummary: document.querySelector('#mission-summary'),
    hintButton: document.querySelector('#hint-button'),
    hintCopy: document.querySelector('#hint-copy'),
    terminalOutput: document.querySelector('#terminal-output'),
    terminalForm: document.querySelector('#terminal-form'),
    terminalInput: document.querySelector('#terminal-input'),
    terminalPrompt: document.querySelector('#terminal-prompt'),
    terminalReset: document.querySelector('#terminal-reset'),
    quizForm: document.querySelector('#quiz-form'),
    quizSubmit: document.querySelector('#quiz-submit'),
    quizReset: document.querySelector('#quiz-reset'),
    quizScore: document.querySelector('#quiz-score'),
    goToSummary: document.querySelector('#go-to-summary'),
    summaryBackToQuiz: document.querySelector('#summary-back-to-quiz'),
    summaryComplete: document.querySelector('#complete-summary'),
    summaryCompletion: document.querySelector('#summary-completion'),
    summaryLessons: document.querySelector('#summary-lessons'),
    summaryLab: document.querySelector('#summary-lab'),
    summaryQuiz: document.querySelector('#summary-quiz'),
    toast: document.querySelector('#toast'),
    toastMessage: document.querySelector('#toast-message')
  };

  let labMissionIds = [];
  let labHints = {
    whoami: 'חשבו על השאלה באנגלית: <code>who am I</code>.',
    'pwd-home': 'השתמשו בפקודה שמדפיסה את ה־working directory.',
    'ls-all': 'שלבו את האפשרויות הקצרות <code>-l</code> ו־<code>-a</code>.',
    'cd-relative': 'אתם כבר בתיקיית הבית, לכן מספיק יעד יחסי: <code>cd projects</code>.',
    'pwd-project': 'הריצו שוב את הפקודה שמדפיסה את הנתיב הנוכחי.',
    'cd-parent': 'שתי נקודות מייצגות את תיקיית האב: <code>cd ..</code>.',
    'cd-absolute': 'הנתיב המלא מתחיל בשורש: <code>cd /home/student/projects</code>.',
    'cd-home': 'טילדה מייצגת את תיקיית הבית: <code>cd ~</code>.',
    'cat-readme': 'עברו תחילה ל־<code>projects</code>, ואז השתמשו ב־<code>cat</code>.',
    'grep-direct': 'הפקודה מקבלת תבנית ואז קובץ: <code>grep Linux README.md</code>.',
    'pipe-filter': 'חברו את <code>cat README.md</code> אל <code>grep Linux</code> בעזרת <code>|</code>.',
    'pipe-count': 'הוסיפו בסוף ה־pipeline את <code>wc -l</code>.',
    'redirect-write': 'הפיקו READY עם <code>echo</code> והפנו אותו בעזרת <code>&gt;</code>.',
    'redirect-append': 'הפיקו DONE והשתמשו הפעם ב־<code>&gt;&gt;</code>.',
    'verify-status': 'הציגו את תוכן <code>status.txt</code> באמצעות <code>cat</code>.',
    'help-ls': 'הוסיפו ל־<code>ls</code> את האפשרות הארוכה <code>--help</code>.'
  };

  let content;
  let currentLesson = 0;
  let currentScene = -1;
  let currentPanel = 'lesson';
  let toastTimer;
  let terminalState = createTerminalState();
  let pendingStudioSelection = null;
  const speeds = [1, 1.25, 1.5, 0.75];
  let speedIndex = 0;

  function defaultProgress() {
    return {
      completedLessons: content?.lessons?.map(() => false) || [],
      labMissions: [],
      quizScore: null,
      summaryViewed: false,
      percent: 0
    };
  }

  function readProgress() {
    try {
      const storedValue = localStorage.getItem(storageKey)
        || (content?.id === 'chapter-02' ? localStorage.getItem(legacyStorageKey) : null);
      const stored = JSON.parse(storedValue);
      const restored = { ...defaultProgress(), ...(stored || {}) };
      restored.completedLessons = content.lessons.map((_, index) => Boolean(restored.completedLessons?.[index]));
      restored.labMissions = Array.isArray(restored.labMissions)
        ? restored.labMissions.filter((mission) => labMissionIds.includes(mission))
        : [];
      return restored;
    } catch {
      return defaultProgress();
    }
  }

  let progress = readProgress();

  function calculateProgress() {
    const lessonPoints = content.lessons.length
      ? (progress.completedLessons.filter(Boolean).length / content.lessons.length) * 40
      : 0;
    const labPoints = labMissionIds.length
      ? (progress.labMissions.length / labMissionIds.length) * 35
      : 0;
    const quizPoints = progress.quizScore >= 80 ? 20 : 0;
    const summaryPoints = progress.summaryViewed ? 5 : 0;
    return Math.round(Math.min(100, lessonPoints + labPoints + quizPoints + summaryPoints));
  }

  function saveProgress(message) {
    progress.percent = calculateProgress();
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress));
    } catch {
      // Progress still works for the current session.
    }
    window.parent.postMessage({ type: 'sprint-course-progress', chapterId: content?.id, progress }, '*');
    updatePathState();
    if (message) showToast(message);
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    elements.toastMessage.textContent = message;
    elements.toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => elements.toast.classList.remove('is-visible'), 2200);
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return '0:00';
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60);
    return `${minutes}:${String(remainder).padStart(2, '0')}`;
  }

  function iconFor(name) {
    const icons = {
      user: '<svg viewBox="0 0 24 24"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 21a7.5 7.5 0 0 1 15 0"/></svg>',
      terminal: '<svg viewBox="0 0 24 24"><path d="M4 5h16v14H4zM7 9l3 3-3 3M12 15h5"/></svg>',
      window: '<svg viewBox="0 0 24 24"><path d="M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01"/></svg>',
      chip: '<svg viewBox="0 0 24 24"><path d="M8 3v3M16 3v3M8 18v3M16 18v3M3 8h3M18 8h3M3 16h3M18 16h3M7 7h10v10H7zM10 10h4v4h-4z"/></svg>',
      check: '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>'
    };
    return icons[name] || icons.terminal;
  }

  function sceneHeading(scene) {
    return `
      <div class="live-scene-heading">
        <span>${scene.kicker || ''}</span>
        <h3>${scene.title || ''}</h3>
      </div>`;
  }

  function sceneCaption(scene) {
    return scene.caption ? `<p class="live-scene-caption">${scene.caption}</p>` : '';
  }

  function slideBrandMarkup() {
    return `
      <div class="slide-brand">
        <img src="../assets/images/logo.png?v=20260823-10" alt="SPRINT Tech Academy — Skills That Work" decoding="async">
      </div>`;
  }

  function sceneVideoMarkup(sceneIndex) {
    const lesson = content.lessons[currentLesson];
    const videoSource = lesson.sceneVideo?.[sceneIndex];
    if (!videoSource) return '';
    const cameraEffects = lesson.sceneVideoEffects?.[sceneIndex];
    const transparentClass = cameraEffects?.removeBackground ? ' is-background-removed' : '';
    return `
      <div class="scene-recording-pip${transparentClass}">
        <video class="scene-recording-video" src="${videoSource}" muted playsinline preload="auto" aria-label="וידאו המרצה לשקופית ${sceneIndex + 1}"></video>
      </div>`;
  }

  function sceneMarkup(scene) {
    if (scene.type === 'title') {
      return `
        <section class="live-scene live-title-scene" data-scene-type="title">
          <div class="live-orbit" aria-hidden="true"><i></i><i></i><i></i></div>
          <div class="live-title-copy">
            <span class="live-kicker live-enter-1">${scene.kicker}</span>
            <h3 class="live-enter-2">${scene.title}</h3>
            <p class="live-enter-3">${scene.subtitle}</p>
            <code class="live-code-pill live-enter-4">${scene.code}</code>
          </div>
        </section>`;
    }

    if (scene.type === 'compare') {
      return `
        <section class="live-scene live-compare-scene" data-scene-type="compare">
          ${sceneHeading(scene)}
          <div class="live-compare-grid">
            ${scene.cards.map((card, index) => `
              <article class="live-compare-card" style="--item-index:${index}">
                <span class="live-card-icon">${card.icon ? iconFor(card.icon) : `<strong dir="ltr">${card.title}</strong>`}</span>
                <small>${card.label}</small>
                ${card.icon ? `<h4>${card.title}</h4>` : ''}
                <p>${card.body}</p>
                ${card.code ? `<code dir="ltr">${card.code}</code>` : ''}
              </article>`).join('')}
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    if (scene.type === 'flow') {
      return `
        <section class="live-scene live-flow-scene" data-scene-type="flow">
          ${sceneHeading(scene)}
          <div class="live-flow-row">
            ${scene.nodes.map((node, index) => `
              ${index ? '<div class="live-flow-bridge" aria-hidden="true"><i></i><i></i><i></i></div>' : ''}
              <article class="live-flow-node ${node.accent ? 'is-accent' : ''}" style="--item-index:${index}">
                <span>${iconFor(node.icon)}</span><h4>${node.title}</h4><p>${node.body}</p>
              </article>`).join('')}
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    if (scene.type === 'syntax') {
      return `
        <section class="live-scene live-syntax-scene" data-scene-type="syntax">
          ${sceneHeading(scene)}
          <div class="live-syntax-media ${scene.referenceImage ? 'has-reference' : ''}">
            <div class="live-syntax-terminal" dir="ltr">
              <div class="live-window-bar"><span><i></i><i></i><i></i></span><small>bash</small></div>
              <div class="live-syntax-line">
                ${scene.tokens.map((token, index) => `
                  <span class="live-syntax-token tone-${token.tone}" style="--item-index:${index}">
                    <code>${token.text}</code><small>${token.label}</small>
                  </span>`).join('')}
              </div>
            </div>
            ${scene.referenceImage ? `
              <figure class="live-real-terminal">
                <div class="live-real-terminal-label"><i aria-hidden="true"></i><span>צילום מטרמינל אמיתי</span></div>
                <div class="live-real-terminal-frame">
                  <img src="${scene.referenceImage}" alt="${scene.referenceAlt || 'צילום מסך מטרמינל Linux אמיתי'}" decoding="async">
                </div>
                <figcaption>${scene.referenceCaption || 'כך זה נראה בפועל'}</figcaption>
              </figure>` : ''}
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    if (scene.type === 'terminal') {
      return `
        <section class="live-scene live-terminal-scene" data-scene-type="terminal">
          ${sceneHeading(scene)}
          <div class="live-terminal-window" dir="ltr">
            <div class="live-window-bar"><span><i></i><i></i><i></i></span><small>student@linux — bash</small></div>
            <div class="live-terminal-body">
              ${(() => {
                let delay = 0.35;
                return scene.lines.map((line) => {
                  const lineDelay = delay.toFixed(2);
                  delay += line.kind === 'command' ? 1.4 : 0.55;
                  if (line.kind === 'command') return `<p class="live-terminal-line is-command" style="--line-delay:${lineDelay}s"><span class="live-prompt">${line.prompt}</span> <span class="live-typing" style="--characters:${line.text.length}">${line.text}</span></p>`;
                  return `<p class="live-terminal-line is-${line.kind}" style="--line-delay:${lineDelay}s">${line.text}</p>`;
                }).join('');
              })()}
              <span class="live-cursor" aria-hidden="true"></span>
            </div>
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    if (scene.type === 'tree') {
      return `
        <section class="live-scene live-tree-scene" data-scene-type="tree">
          ${sceneHeading(scene)}
          <div class="live-tree-map" dir="ltr">
            ${scene.paths.map((path, index) => {
              const depth = Math.max(0, path.split('/').filter(Boolean).length - 1);
              const label = path === '/' ? '/' : path.split('/').filter(Boolean).at(-1);
              return `<div class="live-tree-path ${path === scene.active ? 'is-active' : ''}" style="--depth:${depth};--item-index:${index}"><span>${path === '/' ? '●' : '└─'}</span><code>${label}</code>${path === scene.active ? '<small>אתם כאן</small>' : ''}</div>`;
            }).join('')}
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    if (scene.type === 'pipeline') {
      return `
        <section class="live-scene live-pipeline-scene" data-scene-type="pipeline">
          ${sceneHeading(scene)}
          <div class="live-pipeline-row" dir="ltr">
            ${scene.nodes.map((node, index) => `
              ${index ? '<div class="live-pipe-bridge" aria-hidden="true"><b>|</b><i></i></div>' : ''}
              <article class="live-pipe-node" style="--item-index:${index}"><code>${node.command}</code><p>${node.body}</p></article>`).join('')}
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    if (scene.type === 'recap') {
      return `
        <section class="live-scene live-recap-scene" data-scene-type="recap">
          ${sceneHeading(scene)}
          <div class="live-recap-list">
            ${scene.items.map((item, index) => `<div style="--item-index:${index}"><span>${iconFor('check')}</span><p>${item}</p></div>`).join('')}
          </div>
          ${sceneCaption(scene)}
        </section>`;
    }

    return `<section class="live-scene">${sceneHeading(scene)}${sceneCaption(scene)}</section>`;
  }

  function renderSceneNavigation() {
    const lesson = content.lessons[currentLesson];
    const scenes = lesson.scenes;
    elements.sceneNavigation.innerHTML = scenes.map((scene, index) => `
      <button class="${lesson.sceneAudio?.[index] ? 'is-recorded' : ''}" type="button" data-scene="${index}" aria-label="מעבר לסצנה ${index + 1}: ${scene.title}${lesson.sceneAudio?.[index] ? ', הקלטה פורסמה' : ''}">
        <span></span><small>${index + 1}</small>
      </button>`).join('');
    elements.sceneNavigation.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.scene);
        if (content.lessons[currentLesson].audio) elements.audio.currentTime = scenes[index].start;
        renderScene(index, true);
      });
    });
  }

  function renderScene(index, force = false) {
    const scenes = content.lessons[currentLesson].scenes;
    const safeIndex = Math.max(0, Math.min(scenes.length - 1, index));
    if (!force && safeIndex === currentScene) return;
    currentScene = safeIndex;
    const scene = scenes[currentScene];
    elements.lessonVisual.innerHTML = `${sceneMarkup(scene)}${slideBrandMarkup()}${sceneVideoMarkup(currentScene)}`;
    elements.lessonVisual.dataset.sceneType = scene.type;
    elements.sceneCount.textContent = `סצנה ${currentScene + 1} מתוך ${scenes.length}`;
    elements.sceneNavigation.querySelectorAll('button').forEach((button, buttonIndex) => {
      button.classList.toggle('is-active', buttonIndex === currentScene);
      button.classList.toggle('is-past', buttonIndex < currentScene);
      if (buttonIndex === currentScene) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    syncSceneAudio(currentScene);
    syncSceneVideo(true);
  }

  function updateSceneFromTime(time) {
    const scenes = content.lessons[currentLesson].scenes;
    let sceneIndex = 0;
    scenes.forEach((scene, index) => {
      if (time >= scene.start) sceneIndex = index;
    });
    renderScene(sceneIndex);
  }

  function resetAudio() {
    elements.audio.pause();
    if (elements.audio.getAttribute('src')) elements.audio.currentTime = 0;
    elements.audioToggle.classList.remove('is-playing');
    elements.audioToggle.setAttribute('aria-label', 'הפעלת הקריינות');
    elements.audioSeek.value = 0;
    elements.audioCurrent.textContent = '0:00';
    elements.audioDuration.textContent = '0:00';
  }

  function loadAudioSource(source) {
    resetAudio();
    if (source) {
      if (elements.audio.getAttribute('src') !== source) elements.audio.src = source;
      return;
    }
    elements.audio.removeAttribute('src');
    elements.audio.load();
  }

  function syncSceneAudio(sceneIndex) {
    const lesson = content.lessons[currentLesson];
    if (lesson.audio) return;
    const publishedScenes = lesson.studioAudio?.scenes || {};
    const publishedCount = Object.keys(publishedScenes).length;
    const sceneAudio = lesson.sceneAudio?.[sceneIndex] || null;
    loadAudioSource(sceneAudio);
    elements.audioPlayer.hidden = !sceneAudio;
    if (!elements.audioSourceLabel) return;
    if (sceneAudio) {
      elements.audioSourceLabel.textContent = `הקלטת שקופית ${sceneIndex + 1} · ${publishedCount}/${lesson.scenes.length} פורסמו`;
    } else if (publishedCount) {
      elements.audioSourceLabel.textContent = `שקופית ${sceneIndex + 1} טרם פורסמה · ${publishedCount} מתוך ${lesson.scenes.length} פורסמו`;
    } else {
      elements.audioSourceLabel.textContent = 'טרם פורסמה הקלטה';
    }
    elements.audioToggle.setAttribute('aria-label', `הפעלת הקלטת שקופית ${sceneIndex + 1}`);
  }

  function syncSceneVideo(force = false) {
    const video = elements.lessonVisual.querySelector('.scene-recording-video');
    if (!video) return;
    const lesson = content.lessons[currentLesson];
    const sceneStart = Number(lesson.scenes[currentScene]?.start) || 0;
    const targetTime = Math.max(0, lesson.audio ? elements.audio.currentTime - sceneStart : elements.audio.currentTime);
    const applySync = () => {
      const safeTarget = Number.isFinite(video.duration)
        ? Math.min(targetTime, Math.max(0, video.duration - 0.05))
        : targetTime;
      if (force || Math.abs(video.currentTime - safeTarget) > 0.25) video.currentTime = safeTarget;
      if (!elements.audio.paused) video.play().catch(() => {});
    };
    if (video.readyState >= 1) applySync();
    else video.addEventListener('loadedmetadata', applySync, { once: true });
  }

  function renderLesson(index) {
    currentLesson = Math.max(0, Math.min(content.lessons.length - 1, index));
    const lesson = content.lessons[currentLesson];
    currentScene = -1;
    const hasAudio = Boolean(lesson.audio);
    loadAudioSource(hasAudio ? lesson.audio : null);
    elements.audioPlayer.hidden = !hasAudio;
    if (elements.audioSourceLabel) {
      elements.audioSourceLabel.textContent = lesson.studioAudio
        ? 'הקלטת האולפן'
        : 'טרם פורסמה הקלטה';
    }
    elements.lessonCount.textContent = `שיעור ${currentLesson + 1} מתוך ${content.lessons.length}`;
    renderSceneNavigation();
    renderScene(0, true);
    elements.lessonType.textContent = lesson.type;
    elements.lessonTitle.textContent = lesson.title;
    elements.lessonSummary.textContent = lesson.summary;
    const sceneTranscript = lesson.scenes.map((scene) => scene.narration).filter(Boolean).join(' ');
    elements.transcript.textContent = sceneTranscript || lesson.transcript;
    elements.keyPoints.innerHTML = lesson.keyPoints.map((point) => `
      <div class="key-point">
        <span aria-hidden="true"><svg viewBox="0 0 20 20"><path d="m4.5 10 3.5 3.5 7.5-8"/></svg></span>
        <p>${point}</p>
      </div>`).join('');

    elements.previous.disabled = currentLesson === 0;
    elements.previous.style.visibility = currentLesson === 0 ? 'hidden' : 'visible';
    const isComplete = Boolean(progress.completedLessons[currentLesson]);
    elements.complete.classList.toggle('is-complete', isComplete);
    elements.completeLabel.textContent = isComplete
      ? currentLesson === content.lessons.length - 1 ? 'הושלם — למעבדה' : 'הושלם — לשיעור הבא'
      : currentLesson === content.lessons.length - 1 ? 'סיימתי, למעבדה' : 'סיימתי, לשיעור הבא';
    updatePathState();
  }

  function applyStudioSelection(selection) {
    if (!selection || !Number.isInteger(Number(selection.lesson))) return;
    if (!content) {
      pendingStudioSelection = selection;
      return;
    }

    const lessonIndex = Math.max(0, Math.min(content.lessons.length - 1, Number(selection.lesson)));
    const sceneIndex = Number.isInteger(Number(selection.scene)) ? Number(selection.scene) : 0;
    if (lessonIndex !== currentLesson) renderLesson(lessonIndex);
    renderScene(sceneIndex, true);
  }

  function switchPanel(panel, lessonIndex) {
    if (panel === 'lesson' && Number.isInteger(lessonIndex)) renderLesson(lessonIndex);
    if (panel === currentPanel) {
      updatePathState();
      return;
    }

    const oldPanel = panelMap[currentPanel];
    const nextPanel = panelMap[panel];
    oldPanel.classList.add('is-leaving');
    window.setTimeout(() => {
      oldPanel.hidden = true;
      oldPanel.classList.remove('is-active', 'is-leaving');
      nextPanel.hidden = false;
      requestAnimationFrame(() => nextPanel.classList.add('is-active'));
      currentPanel = panel;
      if (panel === 'summary') renderSummary();
      updatePathState();
      window.scrollTo({ top: document.querySelector('.learning-path').offsetTop - 12, behavior: 'smooth' });
      if (panel === 'lab') elements.terminalInput.focus({ preventScroll: true });
    }, 160);
  }

  function updateLabHint() {
    const nextMission = labMissionIds.find((mission) => !progress.labMissions.includes(mission));
    elements.hintCopy.innerHTML = nextMission
      ? labHints[nextMission]
      : 'כל הכבוד — השלמתם את כל משימות המעבדה.';
    elements.hintButton.disabled = !nextMission;
  }

  function configureLab() {
    const groups = Array.isArray(content.lab?.groups) ? content.lab.groups : [];
    if (groups.length) {
      elements.missionList.innerHTML = groups.map((group, groupIndex) => {
        const start = groups.slice(0, groupIndex)
          .reduce((total, previous) => total + previous.missions.length, 0) + 1;
        return `
          <section class="mission-group" aria-labelledby="mission-stage-${groupIndex + 1}">
            <div class="mission-group-heading"><span>${groupIndex + 1}</span><div><strong id="mission-stage-${groupIndex + 1}">${group.title}</strong><small>${group.subtitle}</small></div></div>
            <ol class="mission-list" start="${start}">
              ${group.missions.map((mission) => `
                <li data-mission="${mission.id}"><span class="mission-check"></span><p>${mission.text}</p></li>`).join('')}
            </ol>
          </section>`;
      }).join('');
      labHints = Object.fromEntries(groups.flatMap((group) => group.missions)
        .map((mission) => [mission.id, mission.hint]));
    }
    labMissionIds = [...elements.missionList.querySelectorAll('[data-mission]')]
      .map((item) => item.dataset.mission);
    if (elements.labKicker && content.lab?.kicker) elements.labKicker.textContent = content.lab.kicker;
    if (elements.labTitle && content.lab?.title) elements.labTitle.textContent = content.lab.title;
    if (elements.labDescription && content.lab?.description) elements.labDescription.textContent = content.lab.description;
    if (elements.missionSummary && content.lab?.summary) elements.missionSummary.textContent = content.lab.summary;
  }

  function updatePathState() {
    let activePathStep = null;
    elements.pathSteps.forEach((step) => {
      const lessonIndex = Number(step.dataset.lesson);
      const panel = step.dataset.panel;
      const isLesson = panel === 'lesson';
      const active = panel === currentPanel && (!isLesson || lessonIndex === currentLesson);
      let complete = false;
      if (isLesson) complete = Boolean(progress.completedLessons[lessonIndex]);
      if (panel === 'lab') complete = progress.labMissions.length === labMissionIds.length;
      if (panel === 'quiz') complete = progress.quizScore >= 80;
      if (panel === 'summary') complete = progress.summaryViewed;
      step.classList.toggle('is-active', active);
      step.classList.toggle('is-complete', complete);
      if (active) activePathStep = step;
      if (active) step.setAttribute('aria-current', isLesson ? 'step' : 'page');
      else step.removeAttribute('aria-current');
    });

    let currentMissionMarked = false;
    elements.missionList.querySelectorAll('[data-mission]').forEach((item) => {
      const complete = progress.labMissions.includes(item.dataset.mission);
      const current = !complete && !currentMissionMarked;
      item.classList.toggle('is-complete', complete);
      item.classList.toggle('is-current', current);
      if (current) {
        item.setAttribute('aria-current', 'step');
        currentMissionMarked = true;
      } else {
        item.removeAttribute('aria-current');
      }
    });
    elements.missionList.querySelectorAll('.mission-group').forEach((group) => {
      const missions = [...group.querySelectorAll('[data-mission]')];
      group.classList.toggle('is-complete', missions.every((item) => progress.labMissions.includes(item.dataset.mission)));
    });
    elements.labCount.textContent = `${progress.labMissions.length}/${labMissionIds.length}`;
    updateLabHint();
    if (elements.summaryLessons) renderSummary();
    if (activePathStep) {
      window.requestAnimationFrame(() => activePathStep.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center'
      }));
    }
  }

  function quizAnswerMarkup(answer) {
    const value = String(answer);
    const plainText = value.replace(/<[^>]+>/g, '').trim();
    const hasHebrew = /[\u0590-\u05ff]/.test(plainText);
    const direction = hasHebrew ? 'rtl' : 'ltr';
    const contentMarkup = !hasHebrew && !/<code\b/i.test(value)
      ? `<code dir="ltr">${value}</code>`
      : value;
    return `<bdi class="answer-copy" dir="${direction}">${contentMarkup}</bdi>`;
  }

  function renderQuiz() {
    elements.quizForm.innerHTML = content.quiz.map((item, questionIndex) => `
      <section class="question-card" data-question="${questionIndex}">
        <div class="question-title">
          <span class="question-number">${questionIndex + 1}</span>
          <h3>${item.question}</h3>
        </div>
        <fieldset class="answer-list">
          <legend class="sr-only">${item.question}</legend>
          ${item.answers.map((answer, answerIndex) => `
            <label class="answer-option">
              <input type="radio" name="question-${questionIndex}" value="${answerIndex}" aria-describedby="quiz-feedback-${questionIndex}">
              ${quizAnswerMarkup(answer)}
            </label>`).join('')}
        </fieldset>
        <div class="answer-feedback" id="quiz-feedback-${questionIndex}" role="status" aria-live="polite" hidden>
          <strong class="answer-feedback-title"></strong>
          <p class="answer-explanation">${item.explanation}</p>
        </div>
      </section>`).join('');

    if (progress.quizScore !== null) {
      elements.quizScore.hidden = false;
      elements.quizScore.querySelector('strong').textContent = `${progress.quizScore}%`;
    }
    elements.goToSummary.hidden = progress.quizScore === null;
  }

  function revealQuizAnswer(card, questionIndex, selectedAnswer) {
    const correctAnswer = content.quiz[questionIndex].correct;
    const isCorrect = selectedAnswer === correctAnswer;
    card.dataset.answered = 'true';
    card.dataset.selectedAnswer = String(selectedAnswer);
    card.classList.add('is-graded');
    card.classList.toggle('is-correct-response', isCorrect);
    card.classList.toggle('is-wrong-response', !isCorrect);
    card.querySelectorAll('.answer-option').forEach((option, answerIndex) => {
      option.classList.toggle('is-correct', answerIndex === correctAnswer);
      option.classList.toggle('is-wrong', answerIndex === selectedAnswer && !isCorrect);
    });
    card.querySelectorAll('input').forEach((input) => { input.disabled = true; });
    const feedback = card.querySelector('.answer-feedback');
    feedback.querySelector('.answer-feedback-title').textContent = isCorrect
      ? 'נכון!'
      : 'לא בדיוק — התשובה הנכונה מסומנת בירוק.';
    feedback.hidden = false;
  }

  function handleQuizSelection(event) {
    const input = event.target.closest('input[type="radio"]');
    if (!input) return;
    const card = input.closest('.question-card');
    if (!card || card.dataset.answered === 'true') return;
    const questionIndex = Number(card.dataset.question);
    revealQuizAnswer(card, questionIndex, Number(input.value));
    const answeredCount = elements.quizForm.querySelectorAll('.question-card[data-answered="true"]').length;
    if (answeredCount === content.quiz.length) showToast('עניתם על כל השאלות — אפשר להציג את הציון');
  }

  function renderSummary() {
    if (!content || !elements.summaryLessons) return;
    const completedLessons = progress.completedLessons.filter(Boolean).length;
    const labComplete = progress.labMissions.length === labMissionIds.length;
    const quizComplete = progress.quizScore >= 80;
    const requirementsComplete = completedLessons === content.lessons.length && labComplete && quizComplete;
    elements.summaryLessons.textContent = `${completedLessons}/${content.lessons.length}`;
    elements.summaryLab.textContent = `${progress.labMissions.length}/${labMissionIds.length}`;
    elements.summaryQuiz.textContent = progress.quizScore === null ? '—' : `${progress.quizScore}%`;
    elements.summaryCompletion.querySelector('strong').textContent = progress.summaryViewed && requirementsComplete
      ? 'הפרק הושלם'
      : requirementsComplete ? 'מוכנים לסיום' : 'עוד קצת';
    elements.summaryCompletion.classList.toggle('is-complete', progress.summaryViewed && requirementsComplete);
    elements.summaryComplete.classList.toggle('is-complete', progress.summaryViewed);
    elements.summaryComplete.textContent = progress.summaryViewed ? 'סיכום הפרק הושלם' : 'סיימתי את הפרק';
  }

  function gradeQuiz(event) {
    event.preventDefault();
    const cards = [...elements.quizForm.querySelectorAll('.question-card')];
    const selections = cards.map((card, index) => card.querySelector(`input[name="question-${index}"]:checked`));
    if (selections.some((selection) => !selection)) {
      showToast(`יש לענות על כל ${content.quiz.length} השאלות לפני הבדיקה`);
      selections.find((selection) => !selection)?.focus?.();
      return;
    }

    let correctCount = 0;
    cards.forEach((card, index) => {
      const selected = Number(selections[index].value);
      const correct = content.quiz[index].correct;
      if (selected === correct) correctCount += 1;
      revealQuizAnswer(card, index, selected);
    });

    progress.quizScore = Math.round((correctCount / content.quiz.length) * 100);
    elements.quizScore.hidden = false;
    elements.quizScore.querySelector('strong').textContent = `${progress.quizScore}%`;
    elements.quizSubmit.hidden = true;
    elements.quizReset.hidden = false;
    elements.goToSummary.hidden = false;
    saveProgress(progress.quizScore >= 80 ? 'מעולה — בדיקת הידע הושלמה!' : 'הציון נשמר. אפשר לנסות שוב כדי להגיע ל־80%');
    window.scrollTo({ top: document.querySelector('#quiz-panel').offsetTop - 10, behavior: 'smooth' });
  }

  function resetQuiz() {
    renderQuiz();
    elements.quizSubmit.hidden = false;
    elements.quizReset.hidden = true;
    elements.goToSummary.hidden = true;
    elements.quizScore.hidden = true;
    elements.quizForm.querySelector('input')?.focus();
  }

  function createTerminalState() {
    return { cwd: '/home/student', history: [], historyIndex: 0, flags: {} };
  }

  const initialDirectories = {
    '/': ['home', 'var', 'etc'],
    '/home': ['student'],
    '/home/student': ['.bash_history', 'notes.txt', 'projects'],
    '/home/student/projects': ['README.md', 'commands.txt'],
    '/var': ['log'],
    '/var/log': ['auth.log'],
    '/etc': ['hostname']
  };

  const initialFiles = {
    '/home/student/.bash_history': 'pwd\nls -la\ncd projects',
    '/home/student/notes.txt': 'Remember: practice a little every day.',
    '/home/student/projects/README.md': 'Linux Fundamentals pilot\nPractice Linux commands safely\nThe Shell connects you to Linux\nFinish the guided lab',
    '/home/student/projects/commands.txt': 'pwd\nls -la\ncd /home/student/projects',
    '/var/log/auth.log': 'Accepted password for student\nSession opened\nSession closed',
    '/etc/hostname': 'linux-lab'
  };

  let directories;
  let files;

  function resetTerminalFileSystem() {
    directories = Object.fromEntries(
      Object.entries(initialDirectories).map(([path, entries]) => [path, [...entries]])
    );
    files = { ...initialFiles };
  }

  resetTerminalFileSystem();

  function normalizePath(input) {
    const base = input.startsWith('/') ? [] : terminalState.cwd.split('/').filter(Boolean);
    const parts = input.replace(/^~(?=\/|$)/, '/home/student').split('/').filter(Boolean);
    if (input.startsWith('/') || input.startsWith('~')) base.length = 0;
    parts.forEach((part) => {
      if (part === '.') return;
      if (part === '..') base.pop();
      else base.push(part);
    });
    return `/${base.join('/')}` || '/';
  }

  function displayPath(path) {
    if (path === '/home/student') return '~';
    if (path.startsWith('/home/student/')) return `~/${path.slice('/home/student/'.length)}`;
    return path;
  }

  function executeSingle(raw, pipedInput = '') {
    const tokens = raw.trim().split(/\s+/);
    const command = tokens[0];
    const args = tokens.slice(1);

    if (!command) return { output: '' };
    const configuredResult = executeConfiguredCommand(raw.trim());
    if (configuredResult) return configuredResult;
    if (command === 'help') return { output: 'Available: pwd, ls, cd, cat, grep, wc, echo, date, whoami, man, history, clear\nRedirection: > overwrite, >> append · Pipe: |' };
    if (command === 'pwd') return { output: terminalState.cwd };
    if (command === 'whoami') return { output: 'student' };
    if (command === 'date') return { output: new Date().toString() };
    if (command === 'history') return { output: terminalState.history.map((item, index) => `${String(index + 1).padStart(3)}  ${item}`).join('\n') };
    if (command === 'clear') return { output: '', clear: true };
    if (command === 'echo') return { output: args.join(' ') };

    if (command === 'cd') {
      const destination = normalizePath(args[0] || '~');
      if (!directories[destination]) return { error: `cd: ${args[0] || ''}: No such directory` };
      terminalState.cwd = destination;
      updateTerminalPrompt();
      return { output: '' };
    }

    if (command === 'ls') {
      if (args.includes('--help')) {
        return { output: 'Usage: ls [OPTION]... [FILE]...\n  -a   include hidden entries\n  -l   use a long listing format\n  --help   display this help' };
      }
      const flags = args.filter((arg) => arg.startsWith('-')).join('');
      const targetArg = args.find((arg) => !arg.startsWith('-'));
      const target = targetArg ? normalizePath(targetArg) : terminalState.cwd;
      const entries = directories[target];
      if (!entries) return { error: `ls: cannot access '${targetArg}': No such directory` };
      const visible = flags.includes('a') ? ['.', '..', ...entries] : entries.filter((entry) => !entry.startsWith('.'));
      if (!flags.includes('l')) return { output: visible.join('  ') };
      return { output: visible.map((entry) => {
        const child = normalizeFrom(target, entry);
        const isDirectory = Boolean(directories[child]) || entry === '.' || entry === '..';
        return `${isDirectory ? 'drwxr-xr-x' : '-rw-r--r--'} 1 student student ${isDirectory ? '4096' : String((files[child] || '').length).padStart(4)} ${entry}`;
      }).join('\n') };
    }

    if (command === 'cat') {
      if (pipedInput && args.length === 0) return { output: pipedInput };
      const target = normalizePath(args[0] || '');
      if (!(target in files)) return { error: `cat: ${args[0] || ''}: No such file` };
      return { output: files[target] };
    }

    if (command === 'grep') {
      const pattern = args[0];
      let source = pipedInput;
      if (!source && args[1]) source = files[normalizePath(args[1])] || '';
      if (!pattern) return { error: 'grep: missing search pattern' };
      return { output: source.split('\n').filter((line) => line.includes(pattern)).join('\n') };
    }

    if (command === 'wc') {
      const source = pipedInput || '';
      if (args.includes('-l')) return { output: String(source ? source.split('\n').length : 0) };
      return { output: `${source.split('\n').length} ${source.trim().split(/\s+/).filter(Boolean).length} ${source.length}` };
    }

    if (command === 'man') return { output: `Manual page for ${args[0] || 'what?'} is not installed in this simulator.` };
    return { error: `${command}: command not found. Type 'help' to see available commands.` };
  }

  function matchesPattern(value, pattern) {
    try {
      return new RegExp(pattern).test(value);
    } catch {
      return false;
    }
  }

  function executeConfiguredCommand(command) {
    const definitions = content?.lab?.commands;
    if (!Array.isArray(definitions)) return null;
    const definition = definitions.find((item) => matchesPattern(command, item.match));
    if (!definition) return null;
    const missingRequirement = (definition.requires || []).find((flag) => !terminalState.flags[flag]);
    if (missingRequirement) {
      return { error: definition.requiresError || 'השלימו תחילה את המשימה הקודמת.' };
    }
    (definition.set || []).forEach((flag) => { terminalState.flags[flag] = true; });
    return {
      output: definition.output || '',
      error: definition.error || '',
      clear: Boolean(definition.clear)
    };
  }

  function normalizeFrom(base, name) {
    if (name === '.') return base;
    if (name === '..') return base.split('/').slice(0, -1).join('/') || '/';
    return `${base === '/' ? '' : base}/${name}`;
  }

  function redirectOutput(targetArg, operator, output) {
    const target = normalizePath(targetArg);
    const parent = target.split('/').slice(0, -1).join('/') || '/';
    const name = target.split('/').filter(Boolean).at(-1);
    if (!name || !directories[parent] || directories[target]) {
      return { error: `redirect: cannot write to '${targetArg}'` };
    }
    const previous = files[target] || '';
    files[target] = operator === '>>' && previous ? `${previous}\n${output}` : output;
    if (!directories[parent].includes(name)) directories[parent].push(name);
    return { output: '' };
  }

  function executeCommand(rawCommand) {
    const command = rawCommand.trim();
    if (!command) return;
    terminalState.history.push(command);
    terminalState.historyIndex = terminalState.history.length;

    appendTerminalLine(`${terminalPromptText()} ${command}`, 'terminal-command-line', true);
    let pipedInput = '';
    let result = { output: '' };
    const redirectMatch = command.match(/^(.*?)(>>|>)\s*([^\s]+)\s*$/);
    const commandBody = redirectMatch ? redirectMatch[1].trim() : command;
    const segments = commandBody.split('|').map((segment) => segment.trim());
    for (const segment of segments) {
      result = executeSingle(segment, pipedInput);
      if (result.error || result.clear) break;
      pipedInput = result.output;
    }

    if (!result.error && !result.clear && redirectMatch) {
      result = redirectOutput(redirectMatch[3], redirectMatch[2], result.output);
    }

    if (result.clear) resetTerminalOutput();
    else if (result.error) appendTerminalLine(result.error, 'terminal-error');
    else if (result.output) appendTerminalLine(result.output, 'terminal-response');

    evaluateMissions(command);
  }

  function terminalPromptText() {
    return `student@linux:${displayPath(terminalState.cwd)}$`;
  }

  function updateTerminalPrompt() {
    elements.terminalPrompt.textContent = terminalPromptText();
  }

  function appendTerminalLine(text, className, hasPrompt = false) {
    const line = document.createElement(text.includes('\n') ? 'pre' : 'p');
    line.className = className;
    if (hasPrompt) {
      const promptEnd = text.indexOf('$') + 1;
      const prompt = document.createElement('span');
      prompt.className = 'prompt-color';
      prompt.textContent = text.slice(0, promptEnd);
      line.append(prompt, document.createTextNode(text.slice(promptEnd)));
    } else {
      line.textContent = text;
    }
    elements.terminalOutput.append(line);
    elements.terminalOutput.scrollTop = elements.terminalOutput.scrollHeight;
  }

  function resetTerminalOutput() {
    const welcome = content?.lab?.welcome || 'Sprint Linux Lab · type <strong>help</strong> for available commands.';
    elements.terminalOutput.innerHTML = `<p class="terminal-welcome">${welcome}</p>`;
  }

  function evaluateMissions(command) {
    const compact = command.replace(/\s+/g, ' ').trim();
    const tokens = compact.split(' ');
    const lsFlags = tokens[0] === 'ls' ? tokens.filter((token) => token.startsWith('-')).join('') : '';
    const achieved = [];
    const configuredMissions = content?.lab?.groups?.flatMap((group) => group.missions) || [];
    configuredMissions.forEach((mission) => {
      const requirementsMet = (mission.requires || []).every((flag) => terminalState.flags[flag]);
      if (requirementsMet && matchesPattern(compact, mission.match)) achieved.push(mission.id);
    });
    if (configuredMissions.length) {
      completeAchievedMissions(achieved);
      return;
    }
    if (compact === 'whoami') achieved.push('whoami');
    if (compact === 'pwd' && terminalState.cwd === '/home/student') achieved.push('pwd-home');
    if (tokens[0] === 'ls' && lsFlags.includes('l') && lsFlags.includes('a') && terminalState.cwd === '/home/student') achieved.push('ls-all');
    if (compact === 'cd projects' && terminalState.cwd === '/home/student/projects') achieved.push('cd-relative');
    if (compact === 'pwd' && terminalState.cwd === '/home/student/projects') achieved.push('pwd-project');
    if (compact === 'cd ..' && terminalState.cwd === '/home/student') achieved.push('cd-parent');
    if (compact === 'cd /home/student/projects' && terminalState.cwd === '/home/student/projects') achieved.push('cd-absolute');
    if (/^cd(?:\s+~)?$/.test(compact) && terminalState.cwd === '/home/student') achieved.push('cd-home');
    if (compact === 'cat README.md' && terminalState.cwd === '/home/student/projects') achieved.push('cat-readme');
    if (compact === 'grep Linux README.md' && terminalState.cwd === '/home/student/projects') achieved.push('grep-direct');
    if (compact === 'cat README.md | grep Linux' && terminalState.cwd === '/home/student/projects') achieved.push('pipe-filter');
    if (compact === 'cat README.md | grep Linux | wc -l' && terminalState.cwd === '/home/student/projects') achieved.push('pipe-count');
    if (/^echo READY\s*>\s*status\.txt$/.test(compact) && files['/home/student/projects/status.txt'] === 'READY') achieved.push('redirect-write');
    if (/^echo DONE\s*>>\s*status\.txt$/.test(compact) && files['/home/student/projects/status.txt'] === 'READY\nDONE') achieved.push('redirect-append');
    if (compact === 'cat status.txt' && files['/home/student/projects/status.txt'] === 'READY\nDONE') achieved.push('verify-status');
    if (compact === 'ls --help') achieved.push('help-ls');

    completeAchievedMissions(achieved);
  }

  function completeAchievedMissions(achieved) {
    let changed = false;
    achieved.forEach((mission) => {
      if (!progress.labMissions.includes(mission)) {
        progress.labMissions.push(mission);
        changed = true;
      }
    });
    if (changed) {
      const finished = progress.labMissions.length === labMissionIds.length;
      saveProgress(finished ? 'המעבדה הושלמה — מצוין!' : 'משימה הושלמה');
    }
  }

  async function loadContent() {
    try {
      const response = await fetch(contentPath, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      content = await response.json();
      storageKey = document.body.dataset.progressKey || `sprint-linux-progress-${content.id}`;
      configureLab();
      progress = readProgress();
      terminalState = createTerminalState();
      resetTerminalFileSystem();
      resetTerminalOutput();
      try {
        const overridesUrl = new URL('studio-audio-overrides.json', response.url);
        const overridesResponse = await fetch(overridesUrl, { cache: 'no-store' });
        if (overridesResponse.ok) {
          const overrides = await overridesResponse.json();
          content.lessons.forEach((lesson) => {
            const published = overrides.lessons?.[`${content.id}::${lesson.id}`];
            if (!published) return;
            lesson.studioAudio = published;
            lesson.sceneAudio = {};
            lesson.sceneVideo = {};
            lesson.sceneVideoEffects = {};
            Object.entries(published.scenes || {}).forEach(([index, scene]) => {
              if (scene?.audio) {
                const sceneAudioUrl = new URL(scene.audio, overridesResponse.url);
                if (overrides.audioRevision) sceneAudioUrl.searchParams.set('audioRevision', overrides.audioRevision);
                lesson.sceneAudio[index] = sceneAudioUrl.href;
              }
              if (scene?.video) {
                const sceneVideoUrl = new URL(scene.video, overridesResponse.url);
                if (overrides.audioRevision) sceneVideoUrl.searchParams.set('audioRevision', overrides.audioRevision);
                lesson.sceneVideo[index] = sceneVideoUrl.href;
                if (scene.cameraEffects) lesson.sceneVideoEffects[index] = scene.cameraEffects;
              }
            });
            if (!published.audio) return;
            if (Array.isArray(published.sceneStarts) && published.sceneStarts.length === lesson.scenes.length) {
              lesson.scenes.forEach((scene, index) => {
                scene.start = Number(published.sceneStarts[index]) || 0;
              });
            }
            const publishedAudioUrl = new URL(published.audio, overridesResponse.url);
            if (overrides.audioRevision) publishedAudioUrl.searchParams.set('audioRevision', overrides.audioRevision);
            lesson.audio = publishedAudioUrl.href;
          });
        }
      } catch {
        // A missing overrides file leaves lessons without published audio silent.
      }
      renderLesson(0);
      renderQuiz();
      renderSummary();
      updatePathState();
      updateTerminalPrompt();
      saveProgress();
      if (pendingStudioSelection) {
        applyStudioSelection(pendingStudioSelection);
        pendingStudioSelection = null;
      }
      if (studioPreview) window.parent.postMessage({ type: 'sprint-studio-ready' }, '*');
    } catch (error) {
      document.querySelector('.chapter-content').innerHTML = `
        <section class="quiz-shell">
          <h2>לא ניתן לטעון את תוכן הפרק</h2>
          <p>יש לפתוח את האתר דרך שרת מקומי, למשל <code>python3 scripts/studio_server.py</code>, ולא ישירות כקובץ.</p>
          <p><small>${String(error.message)}</small></p>
        </section>`;
    }
  }

  elements.pathSteps.forEach((step) => {
    step.addEventListener('click', () => {
      const panel = step.dataset.panel;
      const lessonIndex = Number(step.dataset.lesson);
      switchPanel(panel, Number.isNaN(lessonIndex) ? undefined : lessonIndex);
    });
  });

  elements.previous.addEventListener('click', () => renderLesson(currentLesson - 1));
  elements.complete.addEventListener('click', () => {
    if (!progress.completedLessons[currentLesson]) {
      progress.completedLessons[currentLesson] = true;
      saveProgress('השיעור סומן כהושלם');
    }
    if (currentLesson < content.lessons.length - 1) renderLesson(currentLesson + 1);
    else switchPanel('lab');
  });

  elements.audioToggle.addEventListener('click', async () => {
    if (elements.audio.paused) {
      try {
        await elements.audio.play();
      } catch {
        showToast('קובץ הקריינות עדיין לא זמין');
      }
    } else {
      elements.audio.pause();
    }
  });

  elements.audio.addEventListener('play', () => {
    elements.audioToggle.classList.add('is-playing');
    elements.audioToggle.setAttribute('aria-label', 'השהיית הקריינות');
    syncSceneVideo(true);
  });

  elements.audio.addEventListener('pause', () => {
    elements.audioToggle.classList.remove('is-playing');
    elements.audioToggle.setAttribute('aria-label', 'הפעלת הקריינות');
    elements.lessonVisual.querySelector('.scene-recording-video')?.pause();
  });

  elements.audio.addEventListener('loadedmetadata', () => {
    elements.audioDuration.textContent = formatTime(elements.audio.duration);
  });

  elements.audio.addEventListener('timeupdate', () => {
    const percent = elements.audio.duration ? (elements.audio.currentTime / elements.audio.duration) * 100 : 0;
    elements.audioSeek.value = percent;
    elements.audioCurrent.textContent = formatTime(elements.audio.currentTime);
    if (content.lessons[currentLesson].audio) updateSceneFromTime(elements.audio.currentTime);
    syncSceneVideo();
  });

  elements.audio.addEventListener('ended', () => {
    elements.audioToggle.classList.remove('is-playing');
    elements.lessonVisual.querySelector('.scene-recording-video')?.pause();
    if (content.lessons[currentLesson].audio) {
      if (!progress.completedLessons[currentLesson]) showToast('סיימתם להאזין — סמנו את השיעור כהושלם');
    } else {
      showToast(`סיימתם להאזין להקלטת שקופית ${currentScene + 1}`);
    }
  });

  elements.audioSeek.addEventListener('input', () => {
    if (elements.audio.duration) {
      elements.audio.currentTime = (Number(elements.audioSeek.value) / 100) * elements.audio.duration;
      if (content.lessons[currentLesson].audio) updateSceneFromTime(elements.audio.currentTime);
      syncSceneVideo(true);
    }
  });

  elements.stageFullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await elements.lessonStage.requestFullscreen();
    } catch {
      showToast('מצב מסך מלא אינו נתמך בדפדפן הזה');
    }
  });

  document.addEventListener('fullscreenchange', () => {
    const active = document.fullscreenElement === elements.lessonStage;
    elements.lessonStage.classList.toggle('is-fullscreen', active);
    elements.stageFullscreen.setAttribute('aria-label', active ? 'יציאה ממסך מלא' : 'הצגת השיעור במסך מלא');
  });

  elements.audioSpeed.addEventListener('click', () => {
    speedIndex = (speedIndex + 1) % speeds.length;
    elements.audio.playbackRate = speeds[speedIndex];
    elements.audioSpeed.textContent = `${speeds[speedIndex]}×`;
  });

  elements.hintButton.addEventListener('click', () => {
    const wasHidden = elements.hintCopy.hidden;
    elements.hintCopy.hidden = !wasHidden;
    elements.hintButton.setAttribute('aria-expanded', String(wasHidden));
  });

  elements.terminalForm.addEventListener('submit', (event) => {
    event.preventDefault();
    executeCommand(elements.terminalInput.value);
    elements.terminalInput.value = '';
  });

  elements.terminalInput.addEventListener('keydown', (event) => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key) || terminalState.history.length === 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp') terminalState.historyIndex = Math.max(0, terminalState.historyIndex - 1);
    else terminalState.historyIndex = Math.min(terminalState.history.length, terminalState.historyIndex + 1);
    elements.terminalInput.value = terminalState.history[terminalState.historyIndex] || '';
  });

  elements.terminalReset.addEventListener('click', () => {
    terminalState = createTerminalState();
    resetTerminalFileSystem();
    updateTerminalPrompt();
    resetTerminalOutput();
    elements.terminalInput.focus();
  });

  document.querySelector('#go-to-quiz').addEventListener('click', () => switchPanel('quiz'));
  elements.goToSummary.addEventListener('click', () => switchPanel('summary'));
  elements.summaryBackToQuiz.addEventListener('click', () => switchPanel('quiz'));
  elements.summaryComplete.addEventListener('click', () => {
    progress.summaryViewed = true;
    saveProgress('סיכום הפרק הושלם');
    renderSummary();
  });
  document.querySelector('[data-go-lesson]').addEventListener('click', (event) => switchPanel('lesson', Number(event.currentTarget.dataset.goLesson)));
  elements.quizForm.addEventListener('submit', gradeQuiz);
  elements.quizForm.addEventListener('change', handleQuizSelection);
  elements.quizReset.addEventListener('click', resetQuiz);

  window.addEventListener('message', (event) => {
    if (event.data?.type === 'sprint-studio-select') {
      applyStudioSelection(event.data);
      return;
    }
    if (event.data?.type === 'sprint-course-reset') {
      progress = defaultProgress();
      terminalState = createTerminalState();
      resetTerminalFileSystem();
      resetTerminalOutput();
      updateTerminalPrompt();
      resetQuiz();
      renderLesson(0);
      saveProgress('ההתקדמות אופסה');
    }
  });

  loadContent();
})();
