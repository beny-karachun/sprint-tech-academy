(() => {
  const root = document.querySelector('.app-shell');
  const frame = document.querySelector('#course-frame');
  const menuButton = document.querySelector('[data-sidebar-open]');
  const closeButtons = document.querySelectorAll('[data-sidebar-close]');
  const sidebarToggle = document.querySelector('#sidebar-toggle');
  const resetButton = document.querySelector('#reset-progress');
  const chapterButtons = [...document.querySelectorAll('[data-chapter]')];
  const workspaceKicker = document.querySelector('.workspace-kicker');
  const workspaceChapterTitle = document.querySelector('.workspace-title > strong');
  const progressBar = document.querySelector('#course-progress-bar');
  const progressLabel = document.querySelector('#course-progress-label');
  const savedState = document.querySelector('#saved-state');

  const sidebarStorageKey = 'sprint-course-sidebar-collapsed';
  let saveTimer;

  function currentChapterButton() {
    return chapterButtons.find((button) => button.classList.contains('is-active')) || chapterButtons[0];
  }

  function progressStorageKey(button = currentChapterButton()) {
    return button?.dataset.progressKey || 'sprint-linux-pilot-progress';
  }

  function readProgress(button) {
    try {
      const primary = localStorage.getItem(progressStorageKey(button));
      const legacy = button?.dataset.chapterId === 'chapter-02'
        ? localStorage.getItem('sprint-linux-pilot-progress')
        : null;
      return JSON.parse(primary || legacy) || { percent: 0 };
    } catch {
      return { percent: 0 };
    }
  }

  function courseProgress() {
    if (!chapterButtons.length) return 0;
    const total = chapterButtons.reduce((sum, button) => sum + (Number(readProgress(button).percent) || 0), 0);
    return total / chapterButtons.length;
  }

  function updateProgress(percent) {
    const safePercent = Math.max(0, Math.min(100, Number(percent) || 0));
    progressBar.style.width = `${safePercent}%`;
    progressLabel.textContent = `${Math.round(safePercent)}%`;
  }

  function flashSavedState() {
    savedState.classList.add('is-saving');
    savedState.lastElementChild;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => savedState.classList.remove('is-saving'), 700);
  }

  function closeSidebar() {
    root.dataset.sidebarOpen = 'false';
    menuButton.setAttribute('aria-expanded', 'false');
  }

  function setSidebarCollapsed(collapsed, persist = true) {
    root.dataset.sidebarCollapsed = String(collapsed);
    sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    sidebarToggle.setAttribute('aria-label', collapsed
      ? 'פתיחת סרגל פרקי הקורס'
      : 'סגירת סרגל פרקי הקורס');
    if (!persist) return;
    try {
      localStorage.setItem(sidebarStorageKey, String(collapsed));
    } catch {
      // The sidebar still works for the current session.
    }
  }

  menuButton.addEventListener('click', () => {
    root.dataset.sidebarOpen = 'true';
    menuButton.setAttribute('aria-expanded', 'true');
  });

  closeButtons.forEach((button) => button.addEventListener('click', closeSidebar));

  sidebarToggle.addEventListener('click', () => {
    setSidebarCollapsed(root.dataset.sidebarCollapsed !== 'true');
  });

  resetButton.addEventListener('click', () => {
    const activeButton = currentChapterButton();
    const chapterTitle = activeButton?.dataset.chapterTitle || 'הפרק הנוכחי';
    const confirmed = window.confirm(`לאפס את כל ההתקדמות בפרק “${chapterTitle}”?`);
    if (!confirmed) return;
    localStorage.removeItem(progressStorageKey(activeButton));
    if (activeButton?.dataset.chapterId === 'chapter-02') localStorage.removeItem('sprint-linux-pilot-progress');
    updateProgress(courseProgress());
    frame.contentWindow?.postMessage({ type: 'sprint-course-reset' }, '*');
  });

  function loadChapter(button, updateHash = true) {
    if (!button?.dataset.chapter) return;
    chapterButtons.forEach((chapterButton) => {
      const active = chapterButton === button;
      chapterButton.classList.toggle('is-active', active);
      if (active) chapterButton.setAttribute('aria-current', 'page');
      else chapterButton.removeAttribute('aria-current');
    });
    const title = button.dataset.chapterTitle || button.querySelector('strong')?.textContent || '';
    const number = button.dataset.chapterNumber || '';
    frame.src = button.dataset.chapter;
    frame.title = `תוכן פרק ${title}`;
    workspaceKicker.textContent = `פרק ${number}`;
    workspaceChapterTitle.textContent = title;
    updateProgress(courseProgress());
    if (updateHash && button.dataset.chapterId) history.replaceState(null, '', `#${button.dataset.chapterId}`);
    closeSidebar();
  }

  chapterButtons.forEach((button) => button.addEventListener('click', () => loadChapter(button)));

  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'sprint-course-progress') return;
    const progress = event.data.progress || { percent: 0 };
    const chapterButton = chapterButtons.find((button) => button.dataset.chapterId === event.data.chapterId)
      || currentChapterButton();
    try {
      localStorage.setItem(progressStorageKey(chapterButton), JSON.stringify(progress));
    } catch {
      // The course remains usable if storage is unavailable.
    }
    updateProgress(courseProgress());
    flashSavedState();
  });

  let sidebarCollapsed = false;
  try {
    sidebarCollapsed = localStorage.getItem(sidebarStorageKey) === 'true';
  } catch {
    // Use the default expanded state when storage is unavailable.
  }
  setSidebarCollapsed(sidebarCollapsed, false);
  const chapterFromHash = chapterButtons.find((button) => `#${button.dataset.chapterId}` === window.location.hash);
  if (chapterFromHash && chapterFromHash !== currentChapterButton()) loadChapter(chapterFromHash, false);
  else updateProgress(courseProgress());
})();
