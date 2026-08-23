(() => {
  const elements = {
    chapterSelect: document.querySelector('#chapter-select'),
    lessonSelect: document.querySelector('#lesson-select'),
    lessonMeta: document.querySelector('#lesson-meta'),
    courseAudioState: document.querySelector('#course-audio-state'),
    courseAudioTitle: document.querySelector('#course-audio-title'),
    courseAudioMeta: document.querySelector('#course-audio-meta'),
    resetCourseAudio: document.querySelector('#reset-course-audio'),
    teleprompterSpeed: document.querySelector('#teleprompter-speed'),
    teleprompterSpeedOutput: document.querySelector('#teleprompter-speed-output'),
    sceneEstimate: document.querySelector('#scene-estimate'),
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
    cameraEffects: document.querySelector('#camera-effects'),
    cameraAutoFrame: document.querySelector('#camera-auto-frame'),
    cameraRemoveBackground: document.querySelector('#camera-remove-background'),
    cameraEffectsStatus: document.querySelector('#camera-effects-status'),
    cameraPreview: document.querySelector('#camera-preview'),
    cameraProcessedPreview: document.querySelector('#camera-processed-preview'),
    cameraEffectsIndicator: document.querySelector('#camera-effects-indicator'),
    countdown: document.querySelector('#countdown'),
    openPreview: document.querySelector('#open-preview'),
    takeResult: document.querySelector('#take-result'),
    takeResultTitle: document.querySelector('#take-result-title'),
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
    publishClean: document.querySelector('#publish-clean'),
    libraryViewControl: document.querySelector('#library-view-control'),
    libraryCount: document.querySelector('#library-count'),
    libraryStorage: document.querySelector('#library-storage'),
    libraryEmpty: document.querySelector('#library-empty'),
    libraryList: document.querySelector('#library-list'),
    toast: document.querySelector('#studio-toast')
  };

  const state = {
    catalog: [],
    chapterIndex: 0,
    content: null,
    lessonIndex: 0,
    sceneIndex: 0,
    duration: 0,
    teleprompterWpm: 125,
    captureMode: 'audio',
    segments: [],
    status: 'idle',
    recorder: null,
    cameraMasterRecorder: null,
    cameraMasterRecorderPromise: Promise.resolve(null),
    cameraMasterChunks: [],
    cameraMasterBlob: null,
    cameraMasterFilename: '',
    cameraSourceStream: null,
    cameraProcessor: null,
    activeCameraEffects: null,
    streams: [],
    chunks: [],
    startedAt: 0,
    elapsed: 0,
    sceneStartedAt: 0,
    recordingSceneIndex: 0,
    animationFrame: 0,
    markers: [],
    externalPreview: null,
    resultUrl: '',
    takeFilename: '',
    takeBlob: null,
    currentTakeId: '',
    currentTakeLessonId: '',
    currentTakeSceneIndex: null,
    takeCreatedAt: '',
    cleanedUrl: '',
    cleanedFilename: '',
    mimeType: '',
    noiseSupported: false,
    noiseRequestedAtStart: false,
    noiseApplied: null,
    denoiseAvailable: false,
    denoiseStrength: 'balanced',
    courseAudioAvailable: false,
    courseAudioGain: 1.510710494,
    courseAudioGainDb: 3.58,
    courseAudioRevision: '',
    gainMigrationRunning: false,
    takeLibrary: [],
    libraryMediaUrls: [],
    libraryView: 'folders',
    openLibraryFolders: {},
    toastTimer: 0
  };

  const studioSelectionKey = 'sprint-studio-selection';
  const libraryViewKey = 'sprint-studio-library-view';
  const libraryFolderStateKey = 'sprint-studio-library-folders';
  const cameraEffectsKey = 'sprint-studio-camera-effects';
  const recordingDatabase = {
    name: 'sprint-studio-recordings',
    version: 1,
    store: 'takes'
  };
  let recordingDatabasePromise = null;

  function currentLesson() {
    return state.content?.lessons[state.lessonIndex];
  }

  function currentChapter() {
    return state.catalog[state.chapterIndex] || null;
  }

  function currentPreviewUrl() {
    const previewUrl = currentChapter()?.previewUrl;
    if (!previewUrl) return '';
    const url = new URL(previewUrl, window.location.href);
    url.searchParams.set('studio', '1');
    return url.href;
  }

  function readStudioSelection() {
    try {
      return JSON.parse(localStorage.getItem(studioSelectionKey)) || {};
    } catch {
      return {};
    }
  }

  function saveStudioSelection() {
    const chapter = currentChapter();
    const lesson = currentLesson();
    if (!chapter || !lesson) return;
    try {
      localStorage.setItem(studioSelectionKey, JSON.stringify({ chapterId: chapter.id, lessonId: lesson.id }));
    } catch {
      // The studio still works when browser preferences block localStorage.
    }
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

  function openRecordingDatabase() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('הדפדפן אינו תומך באחסון הקלטות מקומי'));
    if (recordingDatabasePromise) return recordingDatabasePromise;

    recordingDatabasePromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(recordingDatabase.name, recordingDatabase.version);
      request.addEventListener('upgradeneeded', () => {
        const database = request.result;
        if (database.objectStoreNames.contains(recordingDatabase.store)) return;
        const store = database.createObjectStore(recordingDatabase.store, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      });
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(request.error || new Error('פתיחת האחסון המקומי נכשלה')));
      request.addEventListener('blocked', () => reject(new Error('יש לסגור לשוניות ישנות של האולפן ולנסות שוב')));
    });
    return recordingDatabasePromise;
  }

  async function putStoredTake(record) {
    const database = await openRecordingDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(recordingDatabase.store, 'readwrite');
      transaction.objectStore(recordingDatabase.store).put(record);
      transaction.addEventListener('complete', resolve);
      transaction.addEventListener('error', () => reject(transaction.error || new Error('שמירת ההקלטה נכשלה')));
      transaction.addEventListener('abort', () => reject(transaction.error || new Error('שמירת ההקלטה בוטלה')));
    });
  }

  async function getStoredTake(id) {
    const database = await openRecordingDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(recordingDatabase.store).objectStore(recordingDatabase.store).get(id);
      request.addEventListener('success', () => resolve(request.result || null));
      request.addEventListener('error', () => reject(request.error || new Error('קריאת ההקלטה נכשלה')));
    });
  }

  async function getStoredTakes() {
    const database = await openRecordingDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(recordingDatabase.store).objectStore(recordingDatabase.store).getAll();
      request.addEventListener('success', () => {
        const records = request.result || [];
        resolve(records.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
      });
      request.addEventListener('error', () => reject(request.error || new Error('קריאת ספריית ההקלטות נכשלה')));
    });
  }

  async function migrateLegacyCleanGains() {
    if (!state.courseAudioAvailable || state.gainMigrationRunning) return;
    state.gainMigrationRunning = true;
    let migrated = 0;
    let failed = 0;
    try {
      const records = await getStoredTakes();
      const legacyRecords = records.filter((record) =>
        record.cleanBlob && Math.abs((Number(record.cleanGain) || 0) - state.courseAudioGain) > 0.0001
      );
      if (!legacyRecords.length) return;

      showToast(`מעדכן ${legacyRecords.length} הקלטות נקיות ישנות לעוצמה החדשה…`);
      for (const record of legacyRecords) {
        try {
          const migrationHeaders = {
            'Content-Type': record.cleanBlob.type || 'application/octet-stream',
            'X-Capture-Mode': record.captureMode || (record.cleanBlob.type.startsWith('video/') ? 'camera' : 'audio'),
            'X-Lesson-Id': record.lessonId || 'lesson'
          };
          if (Number(record.cleanGain) > 0) migrationHeaders['X-Audio-Gain-Applied'] = String(record.cleanGain);
          const response = await fetch('/api/audio-gain', {
            method: 'POST',
            headers: migrationHeaders,
            body: record.cleanBlob
          });
          if (!response.ok) {
            const detail = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
            throw new Error(detail.error || `HTTP ${response.status}`);
          }

          const updatedBlob = await response.blob();
          const updatedGain = Number(response.headers.get('X-Audio-Gain')) || state.courseAudioGain;
          const latestRecord = await getStoredTake(record.id);
          if (!latestRecord?.cleanBlob || latestRecord.cleanedAt !== record.cleanedAt) continue;
          latestRecord.cleanBlob = updatedBlob;
          latestRecord.cleanGain = updatedGain;
          latestRecord.gainAppliedAt = new Date().toISOString();
          await putStoredTake(latestRecord);
          migrated += 1;
        } catch {
          failed += 1;
        }
      }
      await refreshTakeLibrary();
      if (migrated) showToast(`${migrated} הקלטות נקיות ישנות עודכנו ל־‎+${state.courseAudioGainDb.toFixed(2)} dB`);
      if (!migrated && failed) showToast('עדכון עוצמת ההקלטות הישנות נכשל — הפעילו מחדש את שרת האולפן');
    } catch (error) {
      showToast(`עדכון ההקלטות הישנות נכשל: ${error.message || error}`);
    } finally {
      state.gainMigrationRunning = false;
    }
  }

  async function deleteStoredTake(id) {
    const database = await openRecordingDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(recordingDatabase.store, 'readwrite');
      transaction.objectStore(recordingDatabase.store).delete(id);
      transaction.addEventListener('complete', resolve);
      transaction.addEventListener('error', () => reject(transaction.error || new Error('מחיקת ההקלטה נכשלה')));
      transaction.addEventListener('abort', () => reject(transaction.error || new Error('מחיקת ההקלטה בוטלה')));
    });
  }

  function formatBytes(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
    if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }

  function formatStoredDate(value) {
    try {
      return new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
    } catch {
      return 'תאריך לא ידוע';
    }
  }

  function recordingCountLabel(count) {
    if (count === 0) return 'אין הקלטות';
    if (count === 1) return 'הקלטה אחת';
    return `${count} הקלטות`;
  }

  function createLibraryButton(label, action, id, className = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `library-action ${className}`.trim();
    button.dataset.action = action;
    button.dataset.id = id;
    button.textContent = label;
    return button;
  }

  function catalogLesson(chapterId, lessonId) {
    const chapter = state.catalog.find((item) => item.id === chapterId);
    return chapter?.lessons?.find((lesson) => lesson.id === lessonId) || null;
  }

  function readLibraryPreferences() {
    try {
      const savedView = localStorage.getItem(libraryViewKey);
      if (['folders', 'flat'].includes(savedView)) state.libraryView = savedView;
      const savedFolders = JSON.parse(localStorage.getItem(libraryFolderStateKey) || '{}');
      if (savedFolders && typeof savedFolders === 'object') state.openLibraryFolders = savedFolders;
    } catch {
      state.libraryView = 'folders';
      state.openLibraryFolders = {};
    }
  }

  function saveLibraryFolderState() {
    try {
      localStorage.setItem(libraryFolderStateKey, JSON.stringify(state.openLibraryFolders));
    } catch {
      // Folder navigation still works when localStorage is unavailable.
    }
  }

  function setLibraryView(view, persist = true) {
    state.libraryView = view === 'flat' ? 'flat' : 'folders';
    elements.libraryViewControl.querySelectorAll('button[data-library-view]').forEach((button) => {
      const active = button.dataset.libraryView === state.libraryView;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    if (persist) {
      try {
        localStorage.setItem(libraryViewKey, state.libraryView);
      } catch {
        // The selected view remains active for the current session.
      }
    }
    renderTakeLibrary(state.takeLibrary);
  }

  function recordLocation(record) {
    const directChapter = state.catalog.find((chapter) => chapter.id === record.chapterId);
    const inferredChapter = directChapter || state.catalog.find((chapter) =>
      chapter.lessons?.some((lesson) => lesson.id === record.lessonId)
    );
    const chapterId = inferredChapter?.id || record.chapterId || 'unassigned';
    const lesson = inferredChapter?.lessons?.find((item) => item.id === record.lessonId);
    return {
      chapterId,
      chapterTitle: inferredChapter?.title || record.chapterTitle || 'ללא פרק משויך',
      chapterOrder: inferredChapter ? state.catalog.indexOf(inferredChapter) : Number.MAX_SAFE_INTEGER,
      lessonId: record.lessonId || 'unassigned',
      lessonTitle: lesson?.title || record.lessonTitle || record.lessonId || 'ללא שיעור משויך',
      lessonOrder: lesson ? inferredChapter.lessons.indexOf(lesson) : Number.MAX_SAFE_INTEGER
    };
  }

  function folderRecordingLabel(records) {
    const slideCount = new Set(records.filter((record) => Number.isInteger(record.sceneIndex)).map((record) => record.sceneIndex)).size;
    const takes = recordingCountLabel(records.length);
    return slideCount ? `${slideCount} שקופיות · ${takes}` : takes;
  }

  function createFolderIcon(kind) {
    const icon = document.createElement('span');
    icon.className = `library-folder-icon is-${kind}`;
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = kind === 'chapter'
      ? '<svg viewBox="0 0 24 24"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H10l2 2h7.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5V4Z"/><path d="M9 10h6M9 14h6"/></svg>';
    return icon;
  }

  function createLibraryFolder(kind, key, title, meta, openByDefault, children) {
    const details = document.createElement('details');
    details.className = `library-folder library-${kind}-folder`;
    details.dataset.folderKey = key;
    const savedOpen = state.openLibraryFolders[key];
    details.open = typeof savedOpen === 'boolean' ? savedOpen : openByDefault;

    const summary = document.createElement('summary');
    const copy = document.createElement('span');
    copy.className = 'library-folder-copy';
    const heading = document.createElement('strong');
    heading.textContent = title;
    const description = document.createElement('small');
    description.textContent = meta;
    copy.append(heading, description);
    const chevron = document.createElement('svg');
    chevron.classList.add('library-folder-chevron');
    chevron.setAttribute('viewBox', '0 0 20 20');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = '<path d="m6 8 4 4 4-4"/>';
    summary.append(createFolderIcon(kind), copy, chevron);

    const content = document.createElement('div');
    content.className = `library-folder-content library-${kind}-content`;
    content.replaceChildren(...children);
    details.append(summary, content);
    details.addEventListener('toggle', () => {
      state.openLibraryFolders[key] = details.open;
      saveLibraryFolderState();
    });
    return details;
  }

  function buildFolderLibrary(records) {
    const chapterGroups = new Map();
    records.forEach((record) => {
      const location = recordLocation(record);
      if (!chapterGroups.has(location.chapterId)) {
        chapterGroups.set(location.chapterId, { ...location, lessons: new Map(), records: [] });
      }
      const chapterGroup = chapterGroups.get(location.chapterId);
      chapterGroup.records.push(record);
      if (!chapterGroup.lessons.has(location.lessonId)) {
        chapterGroup.lessons.set(location.lessonId, { ...location, records: [] });
      }
      chapterGroup.lessons.get(location.lessonId).records.push(record);
    });

    chapterGroups.forEach((chapterGroup) => {
      const chapter = state.catalog.find((item) => item.id === chapterGroup.chapterId);
      chapter?.lessons?.forEach((lesson, lessonOrder) => {
        if (chapterGroup.lessons.has(lesson.id)) return;
        chapterGroup.lessons.set(lesson.id, {
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          chapterOrder: state.catalog.indexOf(chapter),
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          lessonOrder,
          records: []
        });
      });
    });

    return [...chapterGroups.values()]
      .sort((a, b) => a.chapterOrder - b.chapterOrder || a.chapterTitle.localeCompare(b.chapterTitle, 'he'))
      .map((chapterGroup, chapterIndex) => {
        const lessonFolders = [...chapterGroup.lessons.values()]
          .sort((a, b) => a.lessonOrder - b.lessonOrder || a.lessonTitle.localeCompare(b.lessonTitle, 'he'))
          .map((lessonGroup, lessonIndex) => {
            const key = `lesson:${chapterGroup.chapterId}:${lessonGroup.lessonId}`;
            const selected = currentChapter()?.id === chapterGroup.chapterId && currentLesson()?.id === lessonGroup.lessonId;
            const orderedRecords = [...lessonGroup.records].sort((a, b) => {
              const aScene = Number.isInteger(a.sceneIndex) ? a.sceneIndex : Number.MAX_SAFE_INTEGER;
              const bScene = Number.isInteger(b.sceneIndex) ? b.sceneIndex : Number.MAX_SAFE_INTEGER;
              return aScene - bScene || String(b.createdAt).localeCompare(String(a.createdAt));
            });
            const items = orderedRecords.map((record) => buildLibraryItem(record, true));
            if (!items.length) {
              const empty = document.createElement('div');
              empty.className = 'library-folder-empty';
              empty.textContent = 'אין עדיין הקלטות בשיעור הזה';
              items.push(empty);
            }
            return createLibraryFolder('lesson', key, lessonGroup.lessonTitle, folderRecordingLabel(lessonGroup.records), selected || (chapterIndex === 0 && lessonIndex === 0), items);
          });
        const key = `chapter:${chapterGroup.chapterId}`;
        const selected = currentChapter()?.id === chapterGroup.chapterId;
        return createLibraryFolder('chapter', key, chapterGroup.chapterTitle, folderRecordingLabel(chapterGroup.records), selected || chapterIndex === 0, lessonFolders);
      });
  }

  function renderTakeLibrary(records) {
    state.libraryMediaUrls.forEach((url) => URL.revokeObjectURL(url));
    state.libraryMediaUrls = [];
    elements.libraryList.classList.toggle('is-folder-view', state.libraryView === 'folders');
    const children = state.libraryView === 'folders'
      ? buildFolderLibrary(records)
      : records.map((record) => buildLibraryItem(record));
    elements.libraryList.replaceChildren(...children);
  }

  function createLibraryMediaUrl(blob) {
    const url = URL.createObjectURL(blob);
    state.libraryMediaUrls.push(url);
    return url;
  }

  function pauseOtherLibraryPlayers(activePlayer) {
    elements.libraryList.querySelectorAll('audio.library-player').forEach((player) => {
      if (player !== activePlayer && !player.paused) player.pause();
    });
  }

  function updateCourseAudioStatus() {
    const chapter = currentChapter();
    const lesson = currentLesson();
    if (!chapter || !lesson) {
      elements.courseAudioState.hidden = true;
      return;
    }
    const published = catalogLesson(chapter.id, lesson.id)?.publishedAudio;
    const publishedScenes = published?.scenes ? Object.keys(published.scenes).length : 0;
    const isComplete = Boolean(published?.audioUrl || published?.audio);
    elements.courseAudioState.hidden = false;
    elements.courseAudioState.classList.toggle('is-published', isComplete);
    elements.courseAudioState.classList.toggle('is-unavailable', !published && !state.courseAudioAvailable);
    elements.resetCourseAudio.hidden = !published;
    if (isComplete) {
      elements.courseAudioTitle.textContent = 'הקלטת האולפן פעילה בשיעור';
      elements.courseAudioMeta.textContent = published.mode === 'scenes'
        ? `${publishedScenes} שקופיות נקיות · התזמון נקבע לפי ההקלטות`
        : `${published.source === 'clean' ? 'גרסה נקייה' : 'קובץ מקור'} · פורסם ${formatStoredDate(published.publishedAt)}`;
    } else if (publishedScenes) {
      elements.courseAudioTitle.textContent = `הוקלטו ${publishedScenes} מתוך ${lesson.scenes.length} שקופיות`;
      elements.courseAudioMeta.textContent = 'פס הקול המלא יופעל אוטומטית אחרי פרסום כל השקופיות';
    } else if (!state.courseAudioAvailable) {
      elements.courseAudioTitle.textContent = 'שרת הפרסום דורש הפעלה מחדש';
      elements.courseAudioMeta.textContent = 'הריצו מחדש: python3 scripts/studio_server.py';
    } else {
      elements.courseAudioTitle.textContent = 'פס הקול המקורי פעיל';
      elements.courseAudioMeta.textContent = 'בחרו טייק מהספרייה כדי להחליף אותו';
    }
  }

  function buildLibraryItem(record, insideLessonFolder = false) {
    const item = document.createElement('article');
    item.className = 'library-item';
    item.dataset.takeId = record.id;
    item.classList.toggle('is-current', record.id === state.currentTakeId);

    const details = document.createElement('div');
    details.className = 'library-item-copy';
    const title = document.createElement('strong');
    const sceneNumber = Number.isInteger(record.sceneIndex) ? record.sceneIndex + 1 : null;
    title.textContent = sceneNumber
      ? insideLessonFolder
        ? `שקופית ${sceneNumber}: ${record.sceneTitle || 'ללא כותרת'}`
        : `${record.lessonTitle || record.lessonId} · שקופית ${sceneNumber}: ${record.sceneTitle || ''}`
      : record.lessonTitle || record.lessonId || 'טייק שמור';
    const meta = document.createElement('span');
    const mode = record.captureMode === 'audio' ? 'קול' : 'וידאו';
    meta.textContent = `${formatStoredDate(record.createdAt)} · ${formatTime(record.duration)} · ${mode}`;
    const badges = document.createElement('div');
    badges.className = 'library-badges';
    const sourceBadge = document.createElement('i');
    sourceBadge.textContent = 'מקור';
    badges.append(sourceBadge);
    if (sceneNumber) {
      const sceneBadge = document.createElement('i');
      sceneBadge.className = 'is-scene';
      sceneBadge.textContent = `שקופית ${sceneNumber}`;
      badges.append(sceneBadge);
    }
    if (record.cleanBlob) {
      const cleanBadge = document.createElement('i');
      cleanBadge.className = 'is-clean';
      cleanBadge.textContent = 'נקי';
      badges.append(cleanBadge);
    }
    if (record.cameraEffects?.autoFrame) {
      const trackingBadge = document.createElement('i');
      trackingBadge.className = 'is-camera-effect';
      trackingBadge.textContent = 'זום ומעקב';
      badges.append(trackingBadge);
    }
    if (record.cameraEffects?.removeBackground) {
      const backgroundBadge = document.createElement('i');
      backgroundBadge.className = 'is-camera-effect';
      backgroundBadge.textContent = 'ללא רקע';
      badges.append(backgroundBadge);
    }
    if (record.cameraMasterBlob) {
      const masterBadge = document.createElement('i');
      masterBadge.className = 'is-camera-master';
      masterBadge.textContent = 'מאסטר מצלמה נשמר';
      badges.append(masterBadge);
    }
    const publishedAudio = catalogLesson(record.chapterId, record.lessonId)?.publishedAudio;
    const publishedEntry = sceneNumber ? publishedAudio?.scenes?.[String(record.sceneIndex)] : publishedAudio;
    const isPublished = publishedEntry?.takeId === record.id;
    if (isPublished) {
      const publishedBadge = document.createElement('i');
      publishedBadge.className = 'is-published';
      publishedBadge.textContent = 'פעיל בקורס';
      badges.append(publishedBadge);
    }
    details.append(title, meta, badges);

    const actions = document.createElement('div');
    actions.className = 'library-actions';
    actions.append(createLibraryButton('פתיחה', 'open', record.id, 'is-primary'));
    const recordingHasVideo = record.cleanBlob?.type.startsWith('video/') || Boolean(record.captureMode && record.captureMode !== 'audio');
    const publishLabel = record.cleanBlob
      ? recordingHasVideo
        ? isPublished ? 'עדכון הווידאו והקול' : 'פרסום הווידאו והקול'
        : isPublished ? 'עדכון הגרסה הנקייה' : 'שימוש בגרסה הנקייה'
      : 'ממתין ל־DeepFilterNet3';
    const publishButton = createLibraryButton(publishLabel, 'publish', record.id, 'is-publish');
    publishButton.disabled = !state.courseAudioAvailable || !record.cleanBlob;
    if (!state.courseAudioAvailable) publishButton.title = 'יש להפעיל מחדש את scripts/studio_server.py כדי לפרסם פס קול';
    else if (!record.cleanBlob) publishButton.title = 'הכפתור יופעל אוטומטית כשניקוי הרעשים יסתיים';
    actions.append(publishButton);
    if (isPublished) {
      const unpublishButton = createLibraryButton(sceneNumber ? 'הסרה מהקורס' : 'חזרה למקור', 'unpublish', record.id, 'is-unpublish');
      unpublishButton.disabled = !state.courseAudioAvailable;
      if (!state.courseAudioAvailable) unpublishButton.title = 'יש להפעיל מחדש את scripts/studio_server.py לפני שינוי פס הקול';
      actions.append(unpublishButton);
    }
    actions.append(createLibraryButton('הורדת מקור', 'download-source', record.id));
    if (record.cameraMasterBlob) actions.append(createLibraryButton('הורדת מצלמה גולמית', 'download-camera-master', record.id));
    if (record.cleanBlob) actions.append(createLibraryButton('הורדת נקי', 'download-clean', record.id));
    const removeButton = createLibraryButton('מחיקה', 'delete', record.id, 'is-danger');
    removeButton.setAttribute('aria-label', `מחיקת ${title.textContent}`);
    actions.append(removeButton);

    const publishedUsesClean = isPublished && publishedEntry?.source === 'clean';
    const useCleanPlayback = publishedUsesClean || (!isPublished && Boolean(record.cleanBlob));
    const playbackBlob = useCleanPlayback && record.cleanBlob ? record.cleanBlob : record.rawBlob;
    const playback = document.createElement('div');
    playback.className = 'library-playback';
    const playbackLabel = document.createElement('span');
    playbackLabel.className = useCleanPlayback && record.cleanBlob ? 'is-clean' : 'is-source';
    playbackLabel.textContent = isPublished
      ? `פעיל בקורס · ${useCleanPlayback && record.cleanBlob ? 'גרסה נקייה' : 'מקור'}`
      : `האזנה · ${useCleanPlayback && record.cleanBlob ? 'גרסה נקייה' : 'מקור'}`;
    playback.append(playbackLabel);
    if (playbackBlob) {
      const player = document.createElement('audio');
      player.className = 'library-player';
      player.controls = true;
      player.preload = 'metadata';
      player.src = createLibraryMediaUrl(playbackBlob);
      player.setAttribute('aria-label', `השמעת ${title.textContent} · ${useCleanPlayback && record.cleanBlob ? 'גרסה נקייה' : 'מקור'}`);
      player.addEventListener('play', () => pauseOtherLibraryPlayers(player));
      playback.append(player);
    } else {
      const unavailable = document.createElement('small');
      unavailable.textContent = 'קובץ ההקלטה אינו זמין בדפדפן הזה';
      playback.append(unavailable);
    }
    item.append(details, actions, playback);
    return item;
  }

  async function updateStorageSummary() {
    if (!navigator.storage?.estimate) {
      elements.libraryStorage.textContent = 'נשמר בדפדפן הזה';
      return;
    }
    try {
      const estimate = await navigator.storage.estimate();
      const persistent = await navigator.storage.persisted?.();
      const usage = formatBytes(estimate.usage);
      const quota = formatBytes(estimate.quota);
      elements.libraryStorage.textContent = `${usage} בשימוש מתוך ${quota}${persistent ? ' · אחסון מוגן' : ''}`;
    } catch {
      elements.libraryStorage.textContent = 'נשמר בדפדפן הזה';
    }
  }

  async function refreshTakeLibrary() {
    try {
      const records = await getStoredTakes();
      state.takeLibrary = records;
      elements.libraryCount.textContent = recordingCountLabel(records.length);
      elements.libraryEmpty.hidden = records.length > 0;
      elements.libraryList.hidden = records.length === 0;
      renderTakeLibrary(records);
      renderSceneRecordingStatus();
      await updateStorageSummary();
    } catch (error) {
      elements.libraryCount.textContent = 'האחסון אינו זמין';
      elements.libraryStorage.textContent = String(error.message || error);
      elements.libraryEmpty.querySelector('strong').textContent = 'לא ניתן לפתוח את הספרייה המקומית';
      elements.libraryEmpty.querySelector('span').textContent = 'נסו לפתוח את האולפן ב־Chrome או Edge דרך localhost.';
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setStatus(status, label) {
    state.status = status;
    elements.headerStatus.dataset.status = status;
    elements.headerStatus.querySelector('span').textContent = label;
  }

  function postSelection() {
    if (!state.content) return;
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

  function updatePresentationSource() {
    const previewUrl = currentPreviewUrl();
    elements.openPreview.disabled = !previewUrl;

    if (previewUrl) {
      elements.iframe.removeAttribute('srcdoc');
      if (elements.iframe.src !== previewUrl) elements.iframe.src = previewUrl;
    } else {
      elements.iframe.srcdoc = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>body{margin:0;display:grid;min-height:100vh;place-content:center;padding:32px;color:#dbe7f5;background:#091524;font-family:Arial,sans-serif;text-align:center}strong{font-size:24px}p{max-width:520px;color:#91a3b8;line-height:1.7}</style></head><body><strong>לא נמצא קובץ HTML לפרק</strong><p>ודאו שב־body של קובץ הפרק קיים data-content שמצביע אל קובץ ה־JSON שנבחר.</p></body></html>`;
    }

    if (state.externalPreview && !state.externalPreview.closed) {
      if (previewUrl) state.externalPreview.location.href = previewUrl;
      else state.externalPreview.close();
    }
  }

  function openPresentationWindow() {
    const previewUrl = currentPreviewUrl();
    if (!previewUrl) {
      showToast('לא נמצא קובץ HTML תואם לפרק הזה');
      return null;
    }
    if (!state.externalPreview || state.externalPreview.closed) {
      state.externalPreview = window.open(previewUrl, 'sprint-presentation-preview', 'popup,width=1280,height=720');
    } else {
      state.externalPreview.location.href = previewUrl;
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
    const authoredSegments = lesson.scenes.map((scene) => String(scene.narration || '').trim());
    if (authoredSegments.every(Boolean)) return authoredSegments;

    const transcript = String(lesson.transcript || '');
    const sentences = transcript.match(/[^.!?…]+(?:[.!?…]+|$)/g)?.map((item) => item.trim()).filter(Boolean) || [transcript];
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
    updateTeleprompterEstimate();
  }

  function targetReadingDuration(sceneIndex = state.sceneIndex) {
    return Math.max(1, wordsIn(state.segments[sceneIndex] || '') / Math.max(1, state.teleprompterWpm) * 60);
  }

  function updateTeleprompterEstimate() {
    if (!elements.teleprompterSpeed) return;
    const words = wordsIn(state.segments[state.sceneIndex] || '');
    const estimate = targetReadingDuration();
    const published = catalogLesson(currentChapter()?.id, currentLesson()?.id)?.publishedAudio;
    const publishedDuration = published?.scenes?.[String(state.sceneIndex)]?.duration;
    elements.teleprompterSpeedOutput.textContent = `${state.teleprompterWpm} מילים בדקה`;
    elements.sceneEstimate.textContent = publishedDuration
      ? `${words} מילים · ההקלטה הפעילה אורכת ${formatTime(publishedDuration)} והיא קובעת את משך השקופית`
      : `${words} מילים · זמן קריאה משוער ${formatTime(estimate)} · ההקלטה בפועל תקבע את משך השקופית`;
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
      <button type="button" data-scene="${index}" aria-label="שקופית ${index + 1}: ${scene.title}">
        <i aria-hidden="true"></i><span>${index + 1}</span>
      </button>`).join('');
    elements.sceneTrack.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => selectScene(Number(button.dataset.scene), true));
    });
    renderSceneRecordingStatus();
  }

  function renderSceneRecordingStatus() {
    const chapter = currentChapter();
    const lesson = currentLesson();
    if (!chapter || !lesson) return;
    const relevantRecords = state.takeLibrary.filter((record) =>
      record.chapterId === chapter.id && record.lessonId === lesson.id && Number.isInteger(record.sceneIndex)
    );
    const published = catalogLesson(chapter.id, lesson.id)?.publishedAudio;
    elements.sceneTrack.querySelectorAll('button').forEach((button, index) => {
      const hasClean = relevantRecords.some((record) => record.sceneIndex === index && record.cleanBlob);
      const publishedScene = published?.scenes?.[String(index)];
      button.classList.toggle('has-clean-recording', hasClean);
      button.classList.toggle('is-published', Boolean(publishedScene));
      button.title = publishedScene
        ? `שקופית ${index + 1}: גרסה נקייה פעילה (${formatTime(publishedScene.duration)})`
        : hasClean
          ? `שקופית ${index + 1}: יש גרסה נקייה מוכנה לפרסום`
          : `שקופית ${index + 1}: עדיין לא הוקלטה`;
    });
  }

  function selectScene(index, userInitiated = false) {
    const lesson = currentLesson();
    if (!lesson) return;
    const safeIndex = Math.max(0, Math.min(lesson.scenes.length - 1, index));
    if (safeIndex !== state.sceneIndex && ['preparing', 'recording', 'paused'].includes(state.status)) {
      if (userInitiated) showToast('סיימו את הטייק לפני מעבר לשקופית אחרת');
      return;
    }
    const changed = safeIndex !== state.sceneIndex;
    state.sceneIndex = safeIndex;

    const scene = lesson.scenes[safeIndex];
    elements.sceneEyebrow.textContent = `שקופית ${safeIndex + 1} מתוך ${lesson.scenes.length}`;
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
    if (!['recording', 'paused'].includes(state.status)) elements.recordLabel.textContent = `הקלטת שקופית ${safeIndex + 1}`;
  }

  function updateLessonMeta() {
    const lesson = currentLesson();
    const published = catalogLesson(currentChapter()?.id, lesson.id)?.publishedAudio;
    const publishedCount = published?.scenes ? Object.keys(published.scenes).length : 0;
    const totalWords = state.segments.reduce((sum, segment) => sum + wordsIn(segment), 0);
    elements.lessonMeta.textContent = `${lesson.scenes.length} שקופיות · ${totalWords} מילים${publishedCount ? ` · ${publishedCount} הוקלטו` : ''}`;
  }

  function applyPublishedTimings(lesson) {
    const published = catalogLesson(currentChapter()?.id, lesson?.id)?.publishedAudio;
    if (!lesson) return;
    if (!Array.isArray(published?.sceneStarts) || published.sceneStarts.length !== lesson.scenes.length) {
      lesson.scenes.forEach((scene) => {
        if (Object.hasOwn(scene, 'studioOriginalStart')) scene.start = scene.studioOriginalStart;
      });
      return;
    }
    lesson.scenes.forEach((scene, index) => {
      if (!Object.hasOwn(scene, 'studioOriginalStart')) scene.studioOriginalStart = scene.start;
      scene.start = Number(published.sceneStarts[index]) || 0;
    });
  }

  function loadTimingAudio() {
    const lesson = currentLesson();
    applyPublishedTimings(lesson);
    const publishedAudio = catalogLesson(currentChapter().id, lesson.id)?.publishedAudio;
    elements.timingSource.dataset.lessonId = lesson.id || '';
    state.duration = estimatedDuration(lesson);
    state.segments = segmentTranscript(lesson);
    updateLessonMeta();
    renderPrompt();

    if (publishedAudio?.audioUrl || lesson.audio) {
      const baseUrl = currentPreviewUrl() || new URL(currentChapter().contentUrl, window.location.href).href;
      const audioUrl = new URL(publishedAudio?.audioUrl || lesson.audio, baseUrl);
      if (state.courseAudioRevision) audioUrl.searchParams.set('audioRevision', state.courseAudioRevision);
      elements.timingSource.src = audioUrl.href;
      elements.timingSource.load();
    } else {
      elements.timingSource.removeAttribute('src');
      elements.timingSource.load();
    }
  }

  function renderLesson(index) {
    state.lessonIndex = Math.max(0, Math.min(state.content.lessons.length - 1, index));
    state.sceneIndex = 0;
    const lesson = currentLesson();
    elements.lessonSelect.value = String(state.lessonIndex);
    renderSceneTrack();
    loadTimingAudio();
    selectScene(0);
    updateCourseAudioStatus();
    elements.takeResult.hidden = true;
    saveStudioSelection();
  }

  async function selectChapter(index, preferredLessonId = '') {
    const safeIndex = Math.max(0, Math.min(state.catalog.length - 1, Number(index) || 0));
    const chapter = state.catalog[safeIndex];
    if (!chapter) throw new Error('לא נמצאו פרקים להקלטה');

    state.chapterIndex = safeIndex;
    elements.chapterSelect.value = String(safeIndex);
    elements.chapterSelect.disabled = true;
    elements.lessonSelect.disabled = true;
    elements.recordButton.disabled = true;
    elements.lessonMeta.textContent = 'טוען את השיעורים בפרק…';

    try {
      const response = await fetch(chapter.contentUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const content = await response.json();
      if (!Array.isArray(content.lessons) || !content.lessons.length) throw new Error('בפרק הזה לא נמצאו שיעורים');
      state.content = content;
      content.lessons.forEach(applyPublishedTimings);
      elements.lessonSelect.replaceChildren(...content.lessons.map((lesson, lessonIndex) => {
        const option = document.createElement('option');
        option.value = String(lessonIndex);
        option.textContent = `${lessonIndex + 1}. ${lesson.title || lesson.id || `שיעור ${lessonIndex + 1}`}`;
        return option;
      }));
      updatePresentationSource();
      const lessonIndex = Math.max(0, content.lessons.findIndex((lesson) => lesson.id === preferredLessonId));
      renderLesson(lessonIndex);
    } catch (error) {
      state.content = null;
      elements.lessonSelect.replaceChildren();
      updatePresentationSource();
      throw error;
    } finally {
      elements.chapterSelect.disabled = false;
      elements.lessonSelect.disabled = false;
      elements.recordButton.disabled = false;
    }
  }

  function selectedCaptureMode() {
    return document.querySelector('input[name="capture-mode"]:checked')?.value || 'audio';
  }

  function selectedCameraEffects() {
    return {
      autoFrame: Boolean(elements.cameraAutoFrame?.checked),
      removeBackground: Boolean(elements.cameraRemoveBackground?.checked)
    };
  }

  function cameraEffectsDescription(effects = selectedCameraEffects()) {
    if (effects.autoFrame && effects.removeBackground) return 'זום ומעקב פעילים · הרקע יוסר';
    if (effects.autoFrame) return 'זום ומעקב פעילים · הרקע נשאר';
    if (effects.removeBackground) return 'הרקע יוסר · מסגור המצלמה נשאר קבוע';
    return 'המצלמה תוקלט ללא אפקטים';
  }

  function updateCameraEffectsUi(stage = 'ready') {
    const isCamera = selectedCaptureMode() === 'camera';
    elements.cameraEffects.hidden = !isCamera;
    if (!isCamera) return;
    const messages = {
      loading: 'טוען את מודל המצלמה המקומי…',
      active: 'המצלמה החכמה מוכנה ומעובדת בזמן אמת',
      fallback: 'העיבוד לא נטען — המצלמה הגולמית תוקלט'
    };
    elements.cameraEffectsStatus.textContent = messages[stage] || cameraEffectsDescription();
  }

  function readCameraEffectsPreferences() {
    try {
      const saved = JSON.parse(localStorage.getItem(cameraEffectsKey) || '{}');
      if (typeof saved.autoFrame === 'boolean') elements.cameraAutoFrame.checked = saved.autoFrame;
      if (typeof saved.removeBackground === 'boolean') elements.cameraRemoveBackground.checked = saved.removeBackground;
    } catch {
      // Default both local camera effects to enabled when preferences are unavailable.
    }
    updateCameraEffectsUi();
  }

  function saveCameraEffectsPreferences() {
    try {
      localStorage.setItem(cameraEffectsKey, JSON.stringify(selectedCameraEffects()));
    } catch {
      // Recording still works when browser preferences block localStorage.
    }
    updateCameraEffectsUi();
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
    state.cameraSourceStream = null;
    state.activeCameraEffects = null;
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
      state.cameraSourceStream = null;
      state.activeCameraEffects = null;
      verifyMicrophoneProcessing(stream);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (['recording', 'paused'].includes(state.status)) stopTake();
      });
      const requestedEffects = selectedCameraEffects();
      if (!requestedEffects.autoFrame && !requestedEffects.removeBackground) {
        elements.cameraPreview.srcObject = stream;
        elements.cameraPreview.hidden = false;
        elements.cameraProcessedPreview.hidden = true;
        elements.cameraEffectsIndicator.hidden = true;
        return stream;
      }

      updateCameraEffectsUi('loading');
      setStatus('preparing', 'טוען מצלמה חכמה מקומית…');
      try {
        const { createCameraProcessor } = await import('./camera-processor.js?v=20260823-10');
        state.cameraProcessor = await createCameraProcessor({
          sourceStream: stream,
          sourceVideo: elements.cameraPreview,
          outputCanvas: elements.cameraProcessedPreview,
          ...requestedEffects,
          onStatus(stage) {
            updateCameraEffectsUi(stage === 'ready' ? 'active' : 'loading');
          }
        });
        state.cameraSourceStream = stream;
        state.activeCameraEffects = state.cameraProcessor.effects;
        state.streams.push(state.cameraProcessor.stream);
        elements.cameraPreview.hidden = true;
        elements.cameraProcessedPreview.hidden = false;
        elements.cameraEffectsIndicator.textContent = cameraEffectsDescription(state.activeCameraEffects);
        elements.cameraEffectsIndicator.hidden = false;
        return state.cameraProcessor.stream;
      } catch (error) {
        state.cameraProcessor?.stop();
        state.cameraProcessor = null;
        state.activeCameraEffects = null;
        elements.cameraPreview.srcObject = stream;
        elements.cameraPreview.hidden = false;
        elements.cameraProcessedPreview.hidden = true;
        elements.cameraEffectsIndicator.hidden = true;
        updateCameraEffectsUi('fallback');
        showToast(`המצלמה החכמה לא נטענה; הטייק יוקלט ללא אפקטים: ${error.message || error}`);
        return stream;
      }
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
    elements.chapterSelect.disabled = locked;
    elements.lessonSelect.disabled = locked;
    document.querySelectorAll('input[name="capture-mode"]').forEach((input) => { input.disabled = locked; });
    elements.teleprompterSpeed.disabled = locked;
    elements.sceneTrack.querySelectorAll('button').forEach((button) => { button.disabled = locked; });
    elements.noiseToggle.disabled = locked || !state.noiseSupported;
    elements.cameraAutoFrame.disabled = locked;
    elements.cameraRemoveBackground.disabled = locked;
  }

  function resetResult() {
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = '';
    if (state.cleanedUrl) URL.revokeObjectURL(state.cleanedUrl);
    state.cleanedUrl = '';
    state.cleanedFilename = '';
    state.takeBlob = null;
    state.cameraMasterBlob = null;
    state.cameraMasterFilename = '';
    state.currentTakeId = '';
    state.currentTakeLessonId = '';
    state.currentTakeSceneIndex = null;
    state.takeCreatedAt = '';
    elements.takeResultTitle.textContent = 'הטייק נשמר בדפדפן';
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
    elements.publishClean.disabled = true;
    elements.publishClean.textContent = 'שימוש בגרסה הנקייה בשקופית';
  }

  function startCameraMasterRecording(options) {
    state.cameraMasterRecorder = null;
    state.cameraMasterChunks = [];
    state.cameraMasterRecorderPromise = Promise.resolve(null);
    if (!state.cameraSourceStream || !state.activeCameraEffects) return;

    const masterStream = state.cameraSourceStream.clone();
    state.streams.push(masterStream);
    const recorderOptions = { ...options };
    state.cameraMasterRecorderPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (blob = null) => {
        if (settled) return;
        settled = true;
        resolve(blob);
      };
      try {
        state.cameraMasterRecorder = new MediaRecorder(masterStream, recorderOptions);
        state.cameraMasterRecorder.addEventListener('dataavailable', (event) => {
          if (event.data.size) state.cameraMasterChunks.push(event.data);
        });
        state.cameraMasterRecorder.addEventListener('stop', () => {
          const mimeType = state.cameraMasterRecorder?.mimeType || state.mimeType || 'video/webm';
          finish(new Blob(state.cameraMasterChunks, { type: mimeType }));
        }, { once: true });
        state.cameraMasterRecorder.addEventListener('error', () => finish(null), { once: true });
        state.cameraMasterRecorder.start(500);
      } catch {
        masterStream.getTracks().forEach((track) => track.stop());
        finish(null);
      }
    });
  }

  async function startTake() {
    if (!state.content || !['idle', 'done'].includes(state.status)) return;
    if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false);
    resetResult();
    setStatus('preparing', 'מכין מיקרופון…');
    elements.recordButton.disabled = true;
    lockControls(true);

    try {
      state.recordingSceneIndex = state.sceneIndex;
      const stream = await prepareCapture();
      await countdown(3);
      state.chunks = [];
      state.elapsed = 0;
      state.sceneStartedAt = 0;
      state.markers = [{ scene: state.recordingSceneIndex, start: 0 }];
      selectScene(state.recordingSceneIndex);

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
      startCameraMasterRecording(options);
      state.startedAt = performance.now();
      setStatus('recording', `מקליט שקופית ${state.recordingSceneIndex + 1}`);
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
    updateWordProgress(state.elapsed / targetReadingDuration(state.recordingSceneIndex));

    state.animationFrame = requestAnimationFrame(tick);
  }

  function togglePause() {
    if (state.status === 'recording') {
      state.elapsed = currentElapsed();
      state.recorder?.pause();
      if (state.cameraMasterRecorder?.state === 'recording') state.cameraMasterRecorder.pause();
      cancelAnimationFrame(state.animationFrame);
      setStatus('paused', `מושהה ב־${formatTime(state.elapsed)}`);
      elements.pauseLabel.textContent = 'המשך';
      return;
    }
    if (state.status === 'paused') {
      state.recorder?.resume();
      if (state.cameraMasterRecorder?.state === 'paused') state.cameraMasterRecorder.resume();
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
    if (state.cameraMasterRecorder && state.cameraMasterRecorder.state !== 'inactive') state.cameraMasterRecorder.stop();
    if (state.recorder && state.recorder.state !== 'inactive') state.recorder.stop();
  }

  function stopStreams() {
    state.cameraProcessor?.stop();
    state.cameraProcessor = null;
    state.streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    state.streams = [];
    state.cameraSourceStream = null;
    elements.cameraPreview.srcObject = null;
    elements.cameraPreview.hidden = true;
    elements.cameraProcessedPreview.hidden = true;
    elements.cameraEffectsIndicator.hidden = true;
  }

  function takeExtension() {
    return state.captureMode === 'audio' ? 'webm' : 'webm';
  }

  function createTakeId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `take-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  async function finalizeTake() {
    const blob = new Blob(state.chunks, { type: state.mimeType || state.recorder?.mimeType || 'application/octet-stream' });
    if (state.cameraMasterRecorder && state.cameraMasterRecorder.state !== 'inactive') state.cameraMasterRecorder.stop();
    const cameraMasterBlob = await Promise.race([
      state.cameraMasterRecorderPromise,
      new Promise((resolve) => window.setTimeout(() => resolve(null), 3000))
    ]);
    const cameraEffects = state.activeCameraEffects ? { ...state.activeCameraEffects } : null;
    state.takeBlob = blob;
    state.cameraMasterBlob = cameraMasterBlob?.size ? cameraMasterBlob : null;
    state.resultUrl = URL.createObjectURL(blob);
    const lesson = currentLesson();
    const sceneIndex = state.recordingSceneIndex;
    const scene = lesson.scenes[sceneIndex];
    state.currentTakeId = createTakeId();
    state.currentTakeLessonId = lesson.id;
    state.currentTakeSceneIndex = sceneIndex;
    state.takeCreatedAt = new Date().toISOString();
    const timestamp = state.takeCreatedAt.replace(/[:.]/g, '-');
    state.takeFilename = `${lesson.id}-scene-${String(sceneIndex + 1).padStart(2, '0')}-${timestamp}.${takeExtension()}`;
    state.cameraMasterFilename = state.cameraMasterBlob
      ? `${lesson.id}-scene-${String(sceneIndex + 1).padStart(2, '0')}-${timestamp}-camera-master.webm`
      : '';
    elements.downloadTake.href = state.resultUrl;
    elements.downloadTake.download = state.takeFilename;

    const hasVideo = state.captureMode !== 'audio';
    elements.resultAudio.hidden = hasVideo;
    elements.resultVideo.hidden = !hasVideo;
    const player = hasVideo ? elements.resultVideo : elements.resultAudio;
    player.src = state.resultUrl;
    const noiseLabel = state.noiseApplied === true ? ' · ניקוי רעשים מקומי' : '';
    elements.takeResultTitle.textContent = `שקופית ${sceneIndex + 1} נשמרה בדפדפן`;
    const effectsLabel = cameraEffects
      ? ` · ${cameraEffects.autoFrame ? 'מעקב וזום' : 'מסגור קבוע'}${cameraEffects.removeBackground ? ' · ללא רקע' : ''}`
      : '';
    elements.resultMeta.textContent = `${scene.title} · ${formatTime(state.elapsed)} · ${state.captureMode === 'audio' ? 'קול' : 'וידאו'} WebM${effectsLabel}${noiseLabel}`;
    elements.takeResult.hidden = false;
    elements.denoiseButton.disabled = !state.denoiseAvailable;
    stopStreams();
    lockControls(false);
    elements.recordButton.classList.remove('is-stopping');
    elements.recordLabel.textContent = `טייק נוסף לשקופית ${sceneIndex + 1}`;
    elements.pauseLabel.textContent = 'השהיה';
    elements.timer.textContent = formatTime(state.elapsed, true);
    updateWordProgress(1);
    setStatus('processing', 'שומר את הטייק בספרייה המקומית…');
    elements.takeResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    const storedRecord = {
      id: state.currentTakeId,
      createdAt: state.takeCreatedAt,
      chapterId: state.content.id,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      recordingScope: 'scene',
      sceneIndex,
      sceneCount: lesson.scenes.length,
      sceneTitle: scene.title,
      captureMode: state.captureMode,
      duration: Number(state.elapsed.toFixed(3)),
      markers: state.markers.map((marker) => ({ ...marker })),
      teleprompterWpm: state.teleprompterWpm,
      noiseApplied: state.noiseApplied,
      rawBlob: blob,
      rawFilename: state.takeFilename,
      rawMimeType: blob.type,
      cameraEffects,
      cameraMasterBlob: state.cameraMasterBlob,
      cameraMasterFilename: state.cameraMasterFilename,
      cameraMasterMimeType: state.cameraMasterBlob?.type || '',
      cleanBlob: null,
      cleanFilename: '',
      cleanStrength: '',
      cleanGain: null
    };

    try {
      await putStoredTake(storedRecord);
      elements.takeResultTitle.textContent = `שקופית ${sceneIndex + 1} נשמרה בספרייה המקומית`;
      setStatus('done', 'הטייק נשמר מקומית');
      await refreshTakeLibrary();
    } catch (error) {
      elements.takeResultTitle.textContent = 'הטייק מוכן, אך לא נשמר בספרייה';
      setStatus('done', 'הטייק מוכן להורדה');
      showToast(error?.name === 'QuotaExceededError' ? 'האחסון המקומי מלא — הורידו את הטייק ופנו מקום' : String(error.message || error));
    }

    setDenoiseStrength('balanced');
    if (state.denoiseAvailable) {
      elements.denoiseStatus.textContent = 'הטייק נשמר · מתחיל ניקוי מאוזן אוטומטי';
      void denoiseTake(true);
    } else {
      elements.denoiseStatus.textContent = 'ניקוי אוטומטי ממתין להפעלת scripts/studio_server.py';
    }
    elements.recordButton.disabled = false;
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
    const takeContext = {
      id: state.currentTakeId,
      blob: state.takeBlob,
      captureMode: state.captureMode,
      lessonId: state.currentTakeLessonId || currentLesson().id,
      strength: state.denoiseStrength
    };
    const strengthLabels = {
      gentle: 'עדינה',
      balanced: 'מאוזנת',
      strong: 'חזקה'
    };
    const strengthLabel = strengthLabels[takeContext.strength] || takeContext.strength;
    elements.denoiseButton.disabled = true;
    elements.denoiseButton.classList.add('is-processing');
    elements.denoiseButton.textContent = automatic ? 'ניקוי אוטומטי…' : 'מנקה רעשים…';
    elements.denoiseStatus.textContent = `DeepFilterNet מנקה את הטייק בעוצמה ${strengthLabel} במחשב הזה`;

    try {
      const response = await fetch('/api/denoise', {
        method: 'POST',
        headers: {
          'Content-Type': takeContext.blob.type || 'application/octet-stream',
          'X-Capture-Mode': takeContext.captureMode,
          'X-Lesson-Id': takeContext.lessonId,
          'X-Denoise-Strength': takeContext.strength
        },
        body: takeContext.blob
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(detail.error || `HTTP ${response.status}`);
      }

      const cleanBlob = await response.blob();
      const cleanFilename = response.headers.get('X-Output-Filename') || `${takeContext.lessonId}-clean.${takeContext.captureMode === 'audio' ? 'mp3' : 'webm'}`;
      const cleanGain = Number(response.headers.get('X-Audio-Gain')) || null;
      if (takeContext.id) {
        try {
          const storedRecord = await getStoredTake(takeContext.id);
          if (storedRecord) {
            storedRecord.cleanBlob = cleanBlob;
            storedRecord.cleanFilename = cleanFilename;
            storedRecord.cleanStrength = takeContext.strength;
            storedRecord.cleanGain = cleanGain;
            storedRecord.cleanedAt = new Date().toISOString();
            await putStoredTake(storedRecord);
            await refreshTakeLibrary();
          }
        } catch (storageError) {
          showToast(`הגרסה הנקייה מוכנה, אך שמירתה נכשלה: ${storageError.message || storageError}`);
        }
      }

      if (state.currentTakeId !== takeContext.id) return;
      if (state.cleanedUrl) URL.revokeObjectURL(state.cleanedUrl);
      state.cleanedUrl = URL.createObjectURL(cleanBlob);
      state.cleanedFilename = cleanFilename;
      const hasVideo = cleanBlob.type.startsWith('video/');
      elements.cleanAudio.hidden = hasVideo;
      elements.cleanVideo.hidden = !hasVideo;
      const player = hasVideo ? elements.cleanVideo : elements.cleanAudio;
      player.src = state.cleanedUrl;
      elements.downloadClean.href = state.cleanedUrl;
      elements.downloadClean.download = state.cleanedFilename;
      elements.cleanResult.hidden = false;
      elements.publishClean.disabled = !state.courseAudioAvailable;
      elements.publishClean.textContent = hasVideo ? 'פרסום הווידאו והקול בשקופית' : 'שימוש בגרסה הנקייה בשקופית';
      elements.denoiseStatus.textContent = `הניקוי ${automatic ? 'האוטומטי ' : ''}הסתיים · עוצמה ${strengthLabel} · קול +${state.courseAudioGainDb.toFixed(2)} dB`;
      showToast(automatic ? 'הניקוי האוטומטי הסתיים — הגרסה הנקייה מוכנה' : 'הניקוי הסתיים — הגרסה הנקייה מוכנה');
      elements.cleanResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      if (state.currentTakeId !== takeContext.id) return;
      elements.denoiseStatus.textContent = 'ניקוי הטייק נכשל';
      showToast(String(error.message || error));
    } finally {
      if (state.currentTakeId !== takeContext.id) return;
      elements.denoiseButton.disabled = !state.denoiseAvailable;
      elements.denoiseButton.classList.remove('is-processing');
      elements.denoiseButton.textContent = 'ניקוי מחדש';
    }
  }

  async function loadStoredTake(id) {
    if (['recording', 'paused', 'preparing'].includes(state.status)) return;
    const record = await getStoredTake(id);
    if (!record?.rawBlob) throw new Error('קובץ המקור של הטייק לא נמצא');

    const chapterIndex = state.catalog.findIndex((chapter) =>
      chapter.id === record.chapterId || chapter.lessons?.some((lesson) => lesson.id === record.lessonId)
    );
    if (chapterIndex >= 0) {
      if (chapterIndex !== state.chapterIndex || !state.content) {
        await selectChapter(chapterIndex, record.lessonId);
      } else {
        const lessonIndex = state.content.lessons.findIndex((lesson) => lesson.id === record.lessonId);
        if (lessonIndex >= 0) renderLesson(lessonIndex);
      }
    }
    if (Number.isInteger(record.sceneIndex)) selectScene(record.sceneIndex);
    resetResult();

    state.currentTakeId = record.id;
    state.currentTakeLessonId = record.lessonId;
    state.currentTakeSceneIndex = Number.isInteger(record.sceneIndex) ? record.sceneIndex : null;
    state.takeCreatedAt = record.createdAt;
    state.takeBlob = record.rawBlob;
    state.takeFilename = record.rawFilename;
    state.captureMode = record.captureMode || (record.rawBlob.type.startsWith('video/') ? 'camera' : 'audio');
    state.elapsed = Number(record.duration) || 0;
    state.markers = Array.isArray(record.markers) ? record.markers : [];
    state.teleprompterWpm = Number(record.teleprompterWpm) || state.teleprompterWpm;
    state.noiseApplied = record.noiseApplied ?? null;

    elements.teleprompterSpeed.value = String(state.teleprompterWpm);
    updateTeleprompterEstimate();
    if (state.content) updateLessonMeta();

    document.querySelectorAll('input[name="capture-mode"]').forEach((input) => {
      input.checked = input.value === state.captureMode;
    });
    updateCameraEffectsUi();

    state.resultUrl = URL.createObjectURL(record.rawBlob);
    const hasVideo = record.rawBlob.type.startsWith('video/') || state.captureMode !== 'audio';
    elements.resultAudio.hidden = hasVideo;
    elements.resultVideo.hidden = !hasVideo;
    const sourcePlayer = hasVideo ? elements.resultVideo : elements.resultAudio;
    sourcePlayer.src = state.resultUrl;
    elements.downloadTake.href = state.resultUrl;
    elements.downloadTake.download = state.takeFilename;
    elements.takeResultTitle.textContent = Number.isInteger(record.sceneIndex)
      ? `טייק שמור · שקופית ${record.sceneIndex + 1}: ${record.sceneTitle || ''}`
      : `טייק שמור · ${record.lessonTitle || record.lessonId}`;
    elements.resultMeta.textContent = `${formatTime(state.elapsed)} · נטען מהספרייה המקומית`;
    elements.takeResult.hidden = false;
    elements.denoiseButton.disabled = !state.denoiseAvailable;
    elements.timer.textContent = formatTime(state.elapsed, true);

    setDenoiseStrength(record.cleanStrength || 'balanced');
    if (record.cleanBlob) {
      state.cleanedUrl = URL.createObjectURL(record.cleanBlob);
      state.cleanedFilename = record.cleanFilename;
      const cleanHasVideo = record.cleanBlob.type.startsWith('video/');
      elements.cleanAudio.hidden = cleanHasVideo;
      elements.cleanVideo.hidden = !cleanHasVideo;
      const cleanPlayer = cleanHasVideo ? elements.cleanVideo : elements.cleanAudio;
      cleanPlayer.src = state.cleanedUrl;
      elements.downloadClean.href = state.cleanedUrl;
      elements.downloadClean.download = state.cleanedFilename;
      elements.cleanResult.hidden = false;
      elements.publishClean.disabled = !state.courseAudioAvailable;
      elements.publishClean.textContent = cleanHasVideo ? 'פרסום הווידאו והקול בשקופית' : 'שימוש בגרסה הנקייה בשקופית';
      elements.denoiseStatus.textContent = 'הגרסה הנקייה נטענה מהספרייה המקומית';
    } else {
      elements.denoiseStatus.textContent = state.denoiseAvailable
        ? 'אין עדיין גרסה נקייה · אפשר להפעיל ניקוי עכשיו'
        : 'המקור שמור · לניקוי יש להפעיל דרך scripts/studio_server.py';
    }

    setStatus('done', 'טייק שמור פתוח');
    elements.recordLabel.textContent = Number.isInteger(record.sceneIndex)
      ? `טייק נוסף לשקופית ${record.sceneIndex + 1}`
      : 'טייק נוסף';
    elements.recordButton.disabled = false;
    elements.takeResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await refreshTakeLibrary();
  }

  async function downloadStoredTake(id, cleaned = false) {
    const record = await getStoredTake(id);
    const blob = cleaned ? record?.cleanBlob : record?.rawBlob;
    const filename = cleaned ? record?.cleanFilename : record?.rawFilename;
    if (!blob) throw new Error(cleaned ? 'אין לטייק גרסה נקייה' : 'קובץ ההקלטה לא נמצא');
    downloadBlob(blob, filename || `sprint-studio-${cleaned ? 'clean' : 'take'}.webm`);
  }

  async function downloadStoredCameraMaster(id) {
    const record = await getStoredTake(id);
    if (!record?.cameraMasterBlob) throw new Error('לטייק הזה אין מאסטר מצלמה גולמי');
    downloadBlob(record.cameraMasterBlob, record.cameraMasterFilename || 'sprint-studio-camera-master.webm');
  }

  function resolveRecordChapterId(record) {
    if (record.chapterId) return record.chapterId;
    return state.catalog.find((chapter) => chapter.lessons?.some((lesson) => lesson.id === record.lessonId))?.id || '';
  }

  function reloadPublishedPreview(chapterId, lessonId) {
    if (currentChapter()?.id !== chapterId) return;
    if (currentLesson()?.id === lessonId) {
      applyPublishedTimings(currentLesson());
      loadTimingAudio();
      updateCourseAudioStatus();
      renderSceneRecordingStatus();
    }
    const previewUrl = currentPreviewUrl();
    if (!previewUrl) return;
    const refreshedUrl = new URL(previewUrl);
    refreshedUrl.searchParams.set('audioRevision', String(Date.now()));
    elements.iframe.src = refreshedUrl.href;
    if (state.externalPreview && !state.externalPreview.closed) state.externalPreview.location.href = refreshedUrl.href;
  }

  async function publishStoredTake(id) {
    if (!state.courseAudioAvailable) throw new Error('שרת הפרסום אינו פעיל. עצרו את השרת והפעילו מחדש: python3 scripts/studio_server.py');
    if (['recording', 'paused', 'preparing'].includes(state.status)) throw new Error('סיימו את ההקלטה הנוכחית לפני פרסום פס קול');
    const record = await getStoredTake(id);
    if (!record?.rawBlob) throw new Error('קובץ ההקלטה לא נמצא');
    if (!record.cleanBlob) throw new Error('DeepFilterNet3 עדיין לא סיים לנקות את הטייק');
    const chapterId = resolveRecordChapterId(record);
    if (!chapterId || !record.lessonId) throw new Error('לא ניתן לזהות לאיזה שיעור שייך הטייק');
    const audioBlob = record.cleanBlob;
    const expectsVideo = record.captureMode === 'camera' || record.captureMode === 'screen' || record.rawBlob.type.startsWith('video/');
    if (expectsVideo && audioBlob.type.startsWith('audio/')) {
      throw new Error('הגרסה הנקייה הישנה מכילה קול בלבד. הפעילו „ניקוי מחדש” על טייק הווידאו ורק אחר כך פרסמו אותו.');
    }
    const isSceneRecording = Number.isInteger(record.sceneIndex);
    setStatus('processing', isSceneRecording ? `מפרסם את שקופית ${record.sceneIndex + 1}…` : 'מפרסם את פס הקול בשיעור…');

    try {
      const headers = {
        'Content-Type': audioBlob.type || 'application/octet-stream',
        'X-Chapter-Id': encodeURIComponent(chapterId),
        'X-Lesson-Id': encodeURIComponent(record.lessonId),
        'X-Take-Id': encodeURIComponent(record.id),
        'X-Source-Variant': 'clean',
        'X-Capture-Mode': record.captureMode || (audioBlob.type.startsWith('video/') ? 'camera' : 'audio')
      };
      if (Number(record.cleanGain) > 0) headers['X-Audio-Gain-Applied'] = String(record.cleanGain);
      if (record.cameraEffects) {
        headers['X-Camera-Auto-Frame'] = String(record.cameraEffects.autoFrame === true);
        headers['X-Camera-Background-Removed'] = String(record.cameraEffects.removeBackground === true);
        headers['X-Camera-Processor'] = record.cameraEffects.processor || 'local-browser';
      }
      if (isSceneRecording) {
        headers['X-Scene-Index'] = String(record.sceneIndex);
        headers['X-Scene-Count'] = String(record.sceneCount || catalogLesson(chapterId, record.lessonId)?.sceneCount || 1);
      }
      const response = await fetch('/api/course-audio', {
        method: 'POST',
        headers,
        body: audioBlob
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(detail.error || `HTTP ${response.status}`);
      }
      const result = await response.json();
      const lesson = catalogLesson(chapterId, record.lessonId);
      if (lesson) lesson.publishedAudio = result.published;
      await refreshTakeLibrary();
      reloadPublishedPreview(chapterId, record.lessonId);
      if (isSceneRecording && !result.published.complete) {
        const count = Object.keys(result.published.scenes || {}).length;
        setStatus('done', `שקופית ${record.sceneIndex + 1} פורסמה`);
        showToast(`השקופית פורסמה · ${count} מתוך ${result.published.sceneCount} מוכנות`);
      } else {
        setStatus('done', 'פס הקול והתזמון פורסמו בשיעור');
        showToast(isSceneRecording
          ? 'כל השקופיות מוכנות — פס הקול והתזמון החדשים פעילים בקורס'
          : `הגרסה הנקייה פעילה עכשיו בשיעור „${record.lessonTitle || record.lessonId}”`);
      }
    } catch (error) {
      setStatus(state.takeBlob ? 'done' : 'idle', state.takeBlob ? 'הטייק מוכן' : 'מוכן לטייק חדש');
      throw error;
    }
  }

  async function unpublishCourseAudio(chapterId, lessonId) {
    if (!chapterId || !lessonId) return;
    if (['recording', 'paused', 'preparing'].includes(state.status)) throw new Error('סיימו את ההקלטה הנוכחית לפני החלפת פס הקול');
    setStatus('processing', 'מחזיר את פס הקול המקורי…');
    try {
      const query = new URLSearchParams({ chapterId, lessonId });
      const response = await fetch(`/api/course-audio?${query}`, { method: 'DELETE' });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(detail.error || `HTTP ${response.status}`);
      }
      const lesson = catalogLesson(chapterId, lessonId);
      if (lesson) lesson.publishedAudio = null;
      const contentLesson = state.content?.lessons.find((item) => item.id === lessonId);
      contentLesson?.scenes.forEach((scene) => {
        if (Object.hasOwn(scene, 'studioOriginalStart')) scene.start = scene.studioOriginalStart;
      });
      await refreshTakeLibrary();
      reloadPublishedPreview(chapterId, lessonId);
      setStatus(state.takeBlob ? 'done' : 'idle', 'פס הקול המקורי חזר לפעול');
      showToast('פס הקול המקורי של השיעור חזר לפעול');
    } catch (error) {
      setStatus(state.takeBlob ? 'done' : 'idle', state.takeBlob ? 'הטייק מוכן' : 'מוכן לטייק חדש');
      throw error;
    }
  }

  async function unpublishCourseScene(chapterId, lessonId, sceneIndex) {
    if (!chapterId || !lessonId || !Number.isInteger(sceneIndex)) return;
    if (['recording', 'paused', 'preparing'].includes(state.status)) throw new Error('סיימו את ההקלטה הנוכחית לפני שינוי פס הקול');
    setStatus('processing', `מסיר את שקופית ${sceneIndex + 1} מהקורס…`);
    try {
      const query = new URLSearchParams({ chapterId, lessonId, sceneIndex: String(sceneIndex) });
      const response = await fetch(`/api/course-audio?${query}`, { method: 'DELETE' });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(detail.error || `HTTP ${response.status}`);
      }
      const result = await response.json();
      if (!result.removed) throw new Error('ההקלטה הזו כבר אינה פעילה בקורס');
      const lesson = catalogLesson(chapterId, lessonId);
      if (lesson) lesson.publishedAudio = result.published || null;
      await refreshTakeLibrary();
      reloadPublishedPreview(chapterId, lessonId);
      setStatus(state.takeBlob ? 'done' : 'idle', `שקופית ${sceneIndex + 1} הוסרה מהקורס`);
      showToast(`שקופית ${sceneIndex + 1} חזרה לקריינות המקורית · עכשיו אפשר למחוק את הטייק`);
    } catch (error) {
      setStatus(state.takeBlob ? 'done' : 'idle', state.takeBlob ? 'הטייק מוכן' : 'מוכן לטייק חדש');
      throw error;
    }
  }

  async function unpublishStoredTake(id) {
    const record = await getStoredTake(id);
    if (!record) return;
    const chapterId = resolveRecordChapterId(record);
    if (Number.isInteger(record.sceneIndex)) {
      await unpublishCourseScene(chapterId, record.lessonId, record.sceneIndex);
    } else {
      await unpublishCourseAudio(chapterId, record.lessonId);
    }
  }

  async function removeStoredTake(id) {
    const record = await getStoredTake(id);
    if (!record) return;
    const publishedAudio = catalogLesson(resolveRecordChapterId(record), record.lessonId)?.publishedAudio;
    const isPublished = Number.isInteger(record.sceneIndex)
      ? publishedAudio?.scenes?.[String(record.sceneIndex)]?.takeId === record.id
      : publishedAudio?.takeId === record.id;
    if (isPublished) throw new Error('הטייק פעיל כרגע בקורס. לחצו קודם על „הסרה מהקורס”.');
    const approved = window.confirm(`למחוק את הטייק של „${record.lessonTitle || record.lessonId}”? אי אפשר לבטל את הפעולה.`);
    if (!approved) return;
    await deleteStoredTake(id);
    if (state.currentTakeId === id) {
      resetResult();
      setStatus('idle', 'מוכן לטייק חדש');
      elements.recordLabel.textContent = 'התחלת הקלטה';
    }
    await refreshTakeLibrary();
    showToast('הטייק נמחק מהספרייה המקומית');
  }

  function downloadTimingManifest() {
    const lesson = currentLesson();
    const sceneIndex = Number.isInteger(state.currentTakeSceneIndex) ? state.currentTakeSceneIndex : state.sceneIndex;
    const scene = lesson.scenes[sceneIndex];
    const manifest = {
      version: 2,
      chapter: state.content.id,
      lesson: lesson.id,
      recording: state.takeFilename,
      recordedAt: new Date().toISOString(),
      duration: Number(state.elapsed.toFixed(3)),
      scope: 'scene',
      scene: {
        index: sceneIndex,
        title: scene.title,
        narration: state.segments[sceneIndex] || '',
        teleprompterWpm: state.teleprompterWpm
      },
      noiseCancellation: {
        requested: state.noiseRequestedAtStart,
        applied: state.noiseApplied
      },
      deepFilterNet: {
        processed: Boolean(state.cleanedUrl),
        strength: state.cleanedUrl ? state.denoiseStrength : null,
        output: state.cleanedFilename || null
      }
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${lesson.id}-scene-${String(sceneIndex + 1).padStart(2, '0')}-timing.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleSceneShortcut(direction) {
    if (!state.content) return;
    if (['preparing', 'recording', 'paused'].includes(state.status)) return;
    selectScene(state.sceneIndex + direction, true);
  }

  async function loadContent() {
    try {
      const response = await fetch('/api/course-catalog', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const catalog = await response.json();
      if (!Array.isArray(catalog.chapters) || !catalog.chapters.length) throw new Error('לא נמצאו קובצי פרקים בתיקיית content');
      state.courseAudioAvailable = catalog.capabilities?.publishAudio === true
        && catalog.capabilities?.publishSceneVideo === true
        && Number(catalog.capabilities?.courseAudioApiVersion) >= 7;
      state.courseAudioGain = Number(catalog.capabilities?.audioGain) || 1.510710494;
      state.courseAudioGainDb = Number(catalog.capabilities?.audioGainDb) || 3.58;
      state.courseAudioRevision = String(catalog.capabilities?.audioRevision || '');
      state.catalog = catalog.chapters;
      elements.chapterSelect.replaceChildren(...state.catalog.map((chapter, chapterIndex) => {
        const option = document.createElement('option');
        option.value = String(chapterIndex);
        option.textContent = `${chapterIndex + 1}. ${chapter.title}`;
        return option;
      }));

      const savedSelection = readStudioSelection();
      const savedChapterIndex = state.catalog.findIndex((chapter) => chapter.id === savedSelection.chapterId);
      await selectChapter(savedChapterIndex >= 0 ? savedChapterIndex : 0, savedSelection.lessonId || '');
      detectNoiseSupport();
      checkDenoiseEngine();
      setStatus('idle', 'מוכן לטייק חדש');
      await refreshTakeLibrary();
      void migrateLegacyCleanGains();
      if (catalog.errors?.length) showToast(`${catalog.errors.length} קובצי תוכן לא נטענו — בדקו את מבנה ה־JSON`);
    } catch (error) {
      elements.chapterSelect.replaceChildren();
      elements.lessonSelect.replaceChildren();
      elements.lessonMeta.textContent = 'לא ניתן לטעון את קטלוג הפרקים. הפעילו את scripts/studio_server.py.';
      setStatus('error', 'שגיאה בטעינת התוכן');
      showToast(String(error.message || error));
    }
  }

  elements.timingSource.addEventListener('loadedmetadata', () => {
    if (elements.timingSource.dataset.lessonId !== (currentLesson()?.id || '')) return;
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

  elements.chapterSelect.addEventListener('change', async () => {
    resetResult();
    setStatus('processing', 'טוען את הפרק…');
    try {
      await selectChapter(Number(elements.chapterSelect.value));
      setStatus('idle', 'מוכן לטייק חדש');
    } catch (error) {
      elements.lessonMeta.textContent = 'טעינת הפרק נכשלה. בדקו את קובץ ה־JSON.';
      setStatus('error', 'שגיאה בטעינת הפרק');
      showToast(String(error.message || error));
    }
  });
  elements.lessonSelect.addEventListener('change', () => {
    resetResult();
    renderLesson(Number(elements.lessonSelect.value));
    setStatus('idle', 'מוכן לטייק חדש');
  });
  elements.teleprompterSpeed.addEventListener('input', () => {
    state.teleprompterWpm = Number(elements.teleprompterSpeed.value) || 125;
    updateTeleprompterEstimate();
  });
  document.querySelectorAll('input[name="capture-mode"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.checked && input.value === 'screen') showToast('מומלץ לפתוח את חלון המצגת לפני ההקלטה');
      if (input.checked) updateCameraEffectsUi();
    });
  });
  elements.cameraAutoFrame.addEventListener('change', saveCameraEffectsPreferences);
  elements.cameraRemoveBackground.addEventListener('change', saveCameraEffectsPreferences);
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
  elements.publishClean.addEventListener('click', async () => {
    if (!state.currentTakeId) return;
    elements.publishClean.disabled = true;
    try {
      await publishStoredTake(state.currentTakeId);
    } catch (error) {
      showToast(String(error.message || error));
    } finally {
      elements.publishClean.disabled = !state.courseAudioAvailable || !state.cleanedUrl;
    }
  });
  elements.resetCourseAudio.addEventListener('click', async () => {
    elements.resetCourseAudio.disabled = true;
    try {
      await unpublishCourseAudio(currentChapter()?.id, currentLesson()?.id);
    } catch (error) {
      showToast(String(error.message || error));
    } finally {
      elements.resetCourseAudio.disabled = false;
    }
  });
  elements.libraryViewControl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-library-view]');
    if (!button || button.dataset.libraryView === state.libraryView) return;
    setLibraryView(button.dataset.libraryView);
  });
  elements.libraryList.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action][data-id]');
    if (!button) return;
    button.disabled = true;
    try {
      if (button.dataset.action === 'open') await loadStoredTake(button.dataset.id);
      if (button.dataset.action === 'download-source') await downloadStoredTake(button.dataset.id, false);
      if (button.dataset.action === 'download-camera-master') await downloadStoredCameraMaster(button.dataset.id);
      if (button.dataset.action === 'download-clean') await downloadStoredTake(button.dataset.id, true);
      if (button.dataset.action === 'publish') await publishStoredTake(button.dataset.id);
      if (button.dataset.action === 'unpublish') await unpublishStoredTake(button.dataset.id);
      if (button.dataset.action === 'delete') await removeStoredTake(button.dataset.id);
    } catch (error) {
      showToast(String(error.message || error));
    } finally {
      button.disabled = false;
    }
  });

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

  window.addEventListener('beforeunload', () => {
    stopStreams();
    state.libraryMediaUrls.forEach((url) => URL.revokeObjectURL(url));
  });
  readLibraryPreferences();
  readCameraEffectsPreferences();
  setLibraryView(state.libraryView, false);
  loadContent();
  refreshTakeLibrary();
})();
