(() => {
  const root = document.querySelector('.app-shell');
  const frame = document.querySelector('#course-frame');
  const menuButton = document.querySelector('[data-sidebar-open]');
  const closeButtons = document.querySelectorAll('[data-sidebar-close]');
  const focusButton = document.querySelector('#focus-toggle');
  const resetButton = document.querySelector('#reset-progress');
  const progressBar = document.querySelector('#course-progress-bar');
  const progressLabel = document.querySelector('#course-progress-label');
  const savedState = document.querySelector('#saved-state');

  const storageKey = 'sprint-linux-pilot-progress';
  let saveTimer;

  function readProgress() {
    try {
      return JSON.parse(localStorage.getItem(storageKey)) || { percent: 0 };
    } catch {
      return { percent: 0 };
    }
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

  menuButton.addEventListener('click', () => {
    root.dataset.sidebarOpen = 'true';
    menuButton.setAttribute('aria-expanded', 'true');
  });

  closeButtons.forEach((button) => button.addEventListener('click', closeSidebar));

  focusButton.addEventListener('click', () => {
    const enabled = root.dataset.focusMode !== 'true';
    root.dataset.focusMode = String(enabled);
    focusButton.setAttribute('aria-pressed', String(enabled));
  });

  resetButton.addEventListener('click', () => {
    const confirmed = window.confirm('לאפס את כל ההתקדמות בפרק הפיילוט?');
    if (!confirmed) return;
    localStorage.removeItem(storageKey);
    updateProgress(0);
    frame.contentWindow?.postMessage({ type: 'sprint-course-reset' }, '*');
  });

  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'sprint-course-progress') return;
    const progress = event.data.progress || { percent: 0 };
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress));
    } catch {
      // The course remains usable if storage is unavailable.
    }
    updateProgress(progress.percent);
    flashSavedState();
  });

  updateProgress(readProgress().percent);
})();
