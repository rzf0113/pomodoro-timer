/* ══════════════════════════════════════════════════════════════════
   番茄钟 - Pomodoro Timer
   ══════════════════════════════════════════════════════════════════ */

// ── Defaults ────────────────────────────────────────────────────
const DEFAULTS = {
  workDuration: 25,
  shortBreak: 5,
  longBreak: 15,
  sessionsBeforeLongBreak: 4,
  autoStartBreak: true,
  autoStartWork: false,
};

const STORAGE_KEY = 'pomodoro-v1';

// ── DOM refs ────────────────────────────────────────────────────
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const timerDisplay   = $('#timerDisplay');
const timerStatus    = $('#timerStatus');
const timerSession   = $('#timerSession');
const progressFill   = $('#progressFill');
const sessionDots    = $('#sessionDots');
const btnStart       = $('#btnStart');
const btnPause       = $('#btnPause');
const btnResume      = $('#btnResume');
const btnReset       = $('#btnReset');
const statSessions   = $('#statSessions');
const statMinutes    = $('#statMinutes');
const statStreak     = $('#statStreak');
const taskInput      = $('#taskInput');
const btnAddTask     = $('#btnAddTask');
const taskList       = $('#taskList');
const settingsToggle = $('#settingsToggle');
const settingsPanel  = $('#settingsPanel');
const settingsArrow  = $('#settingsArrow');
const btnSave        = $('#btnSaveSettings');

// ── State ───────────────────────────────────────────────────────
const CIRCUMFERENCE = 553; // 2 * π * 88

let state = {
  mode: 'work',          // work | break | longBreak
  timer: 'idle',         // idle | running | paused
  remaining: 0,
  completedInCycle: 0,   // work sessions done in current cycle
  totalSessions: 0,      // lifetime completed work sessions
  focusMinutes: 0,       // today's focus minutes
  streak: 0,
  lastDate: null,
  settings: { ...DEFAULTS },
};

let timerInterval = null;

// ── Initialisation ──────────────────────────────────────────────
async function init() {
  await loadPersisted();

  const s = state.settings;
  $('#setWork').value     = s.workDuration;
  $('#setShort').value    = s.shortBreak;
  $('#setLong').value     = s.longBreak;
  $('#setInterval').value = s.sessionsBeforeLongBreak;
  $('#setAutoBreak').checked = s.autoStartBreak;
  $('#setAutoWork').checked  = s.autoStartWork;

  resetTimer();
  renderStats();
  renderTasks();
  bindEvents();
}

// ── Persistence ─────────────────────────────────────────────────
async function loadPersisted() {
  try {
    const raw = await window.pomodoro.settings.read();
    const saved = raw[STORAGE_KEY];
    if (saved) applyPersisted(saved);

    const stats = await window.pomodoro.stats.read();
    applyStats(stats);
  } catch { /* use defaults */ }
}

function applyPersisted(saved) {
  if (saved.settings) Object.assign(state.settings, saved.settings);
  if (saved.mode) state.mode = saved.mode;
  if (typeof saved.completedInCycle === 'number') state.completedInCycle = saved.completedInCycle;
}

function applyStats(stats) {
  const today = dateStr();
  if (stats.date === today) {
    state.totalSessions = stats.totalSessions || 0;
    state.focusMinutes  = stats.focusMinutes || 0;
  } else {
    // Check streak
    const yesterday = dateStr(Date.now() - 86400000);
    state.streak = stats.date === yesterday ? (stats.streak || 0) + 1 : 1;
    state.totalSessions = 0;
    state.focusMinutes = 0;
  }
  state.lastDate = today;
}

async function persist() {
  const data = {
    mode: state.mode,
    completedInCycle: state.completedInCycle,
    settings: state.settings,
  };
  await window.pomodoro.settings.write({ [STORAGE_KEY]: data });
}

async function persistStats() {
  await window.pomodoro.stats.write({
    date: dateStr(),
    totalSessions: state.totalSessions,
    focusMinutes: state.focusMinutes,
    streak: state.streak,
  });
}

function dateStr(ts) {
  const d = ts ? new Date(ts) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// ── Timer Logic ─────────────────────────────────────────────────
function getDuration() {
  if (state.mode === 'work') return state.settings.workDuration * 60;
  if (state.mode === 'longBreak') return state.settings.longBreak * 60;
  return state.settings.shortBreak * 60;
}

function resetTimer() {
  stopInterval();
  state.timer = 'idle';
  state.remaining = getDuration();
  updateUI();
  showControls('idle');
}

function startTimer() {
  if (state.timer === 'idle') state.remaining = getDuration();
  state.timer = 'running';
  showControls('running');
  startInterval();
}

function pauseTimer() {
  state.timer = 'paused';
  stopInterval();
  showControls('paused');
}

function resumeTimer() {
  state.timer = 'running';
  showControls('running');
  startInterval();
}

function startInterval() {
  stopInterval();
  timerInterval = setInterval(tick, 1000);
}

function stopInterval() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}

function tick() {
  state.remaining--;
  updateUI();

  if (state.remaining <= 0) {
    stopInterval();
    onSessionComplete();
  }
}

function onSessionComplete() {
  playBeep();
  flashWindow();

  if (state.mode === 'work') {
    state.totalSessions++;
    state.focusMinutes += state.settings.workDuration;
    state.completedInCycle++;
    persistStats();

    // Desktop notification
    window.pomodoro.notification.show(
      '🍅 番茄完成！',
      `已完成 ${state.totalSessions} 个番茄，专注 ${state.focusMinutes} 分钟`
    );

    // Decide next mode
    if (state.completedInCycle >= state.settings.sessionsBeforeLongBreak) {
      state.mode = 'longBreak';
      state.completedInCycle = 0;
    } else {
      state.mode = 'break';
    }
    persist();

    if (state.settings.autoStartBreak) {
      resetTimer();
      startTimer();
    } else {
      resetTimer();
    }
  } else {
    // Break / long break → back to work
    state.mode = 'work';
    persist();

    window.pomodoro.notification.show(
      '⏰ 休息结束',
      '该开始下一个番茄了！'
    );

    if (state.settings.autoStartWork) {
      resetTimer();
      startTimer();
    } else {
      resetTimer();
    }
  }
  renderStats();
}

function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const play = (freq, start, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = freq; osc.type = 'sine';
      gain.gain.setValueAtTime(0.25, start);
      gain.gain.exponentialRampToValueAtTime(0.01, start + dur);
      osc.start(start); osc.stop(start + dur);
    };
    play(800, ctx.currentTime, 0.5);
    play(1000, ctx.currentTime + 0.15, 0.5);
    play(1000, ctx.currentTime + 0.65, 0.4);
    play(1200, ctx.currentTime + 0.8, 0.4);
  } catch { /* audio not available */ }
}

function flashWindow() {
  document.body.classList.add('flash');
  setTimeout(() => document.body.classList.remove('flash'), 1800);
}

// ── UI Updates ──────────────────────────────────────────────────
function updateUI() {
  const mins = Math.floor(state.remaining / 60);
  const secs = state.remaining % 60;
  timerDisplay.textContent = `${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;

  // Progress ring
  const total = getDuration();
  const progress = total > 0 ? state.remaining / total : 1;
  const offset = CIRCUMFERENCE * (1 - progress);
  progressFill.style.strokeDashoffset = offset;

  // Status text
  const labels = { work: '工作时间', break: '短休息', longBreak: '长休息' };
  timerStatus.textContent = labels[state.mode] || '';

  // Session info
  const n = state.settings.sessionsBeforeLongBreak;
  timerSession.textContent = `第 ${Math.min(state.completedInCycle + 1, n)} / ${n} 个番茄`;

  // Body class for colors
  document.body.className = `mode-${state.mode}`;

  // Session dots
  renderDots();

  // Window title
  if (state.timer === 'running' || state.timer === 'paused') {
    document.title = `${timerDisplay.textContent} - 番茄钟`;
  } else {
    document.title = '🍅 番茄钟';
  }
}

function renderDots() {
  const dots = sessionDots.querySelectorAll('.dot');
  const completed = state.mode === 'longBreak' ? dots.length
                   : state.mode === 'break' ? state.completedInCycle
                   : state.completedInCycle;
  const current = state.mode === 'work' ? state.completedInCycle : -1;

  dots.forEach((dot, i) => {
    dot.className = 'dot';
    if (i < completed) dot.classList.add('completed');
    if (i === current && state.timer === 'running') dot.classList.add('active');
  });
}

function showControls(status) {
  btnStart.hidden = status !== 'idle';
  btnPause.hidden = status !== 'running';
  btnResume.hidden = status !== 'paused';
  btnReset.hidden = status === 'idle';
}

// ── Stats ───────────────────────────────────────────────────────
function renderStats() {
  statSessions.textContent = state.totalSessions;
  statMinutes.textContent = state.focusMinutes;
  statStreak.textContent = state.streak || 0;
}

// ── Tasks ───────────────────────────────────────────────────────
async function renderTasks() {
  const tasks = await window.pomodoro.tasks.read();
  taskList.innerHTML = '';

  if (!tasks.length) {
    taskList.innerHTML = '<div class="empty-tasks">暂无任务，添加一个吧</div>';
    return;
  }

  tasks.forEach((t, i) => {
    const div = document.createElement('div');
    div.className = 'task-item';
    div.innerHTML = `
      <label>
        <input type="checkbox" ${t.done ? 'checked' : ''} data-idx="${i}" />
        <span class="task-text">${escapeHtml(t.text)}</span>
      </label>
      <button class="task-del" data-idx="${i}">✕</button>
    `;
    taskList.appendChild(div);
  });

  // Bind checkbox events
  taskList.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', toggleTask);
  });

  // Bind delete events
  taskList.querySelectorAll('.task-del').forEach(btn => {
    btn.addEventListener('click', deleteTask);
  });
}

async function addTask() {
  const text = taskInput.value.trim();
  if (!text) return;
  const tasks = await window.pomodoro.tasks.read();
  tasks.push({ text, done: false, createdAt: Date.now() });
  await window.pomodoro.tasks.write(tasks);
  taskInput.value = '';
  renderTasks();
}

async function toggleTask(e) {
  const idx = parseInt(e.target.dataset.idx);
  const tasks = await window.pomodoro.tasks.read();
  if (tasks[idx]) tasks[idx].done = e.target.checked;
  await window.pomodoro.tasks.write(tasks);
}

async function deleteTask(e) {
  const idx = parseInt(e.target.dataset.idx);
  const tasks = await window.pomodoro.tasks.read();
  tasks.splice(idx, 1);
  await window.pomodoro.tasks.write(tasks);
  renderTasks();
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

// ── Settings ────────────────────────────────────────────────────
function toggleSettings() {
  settingsPanel.classList.toggle('open');
  settingsArrow.classList.toggle('open');
}

function saveSettings() {
  state.settings.workDuration           = Math.max(1, parseInt($('#setWork').value) || DEFAULTS.workDuration);
  state.settings.shortBreak             = Math.max(1, parseInt($('#setShort').value) || DEFAULTS.shortBreak);
  state.settings.longBreak              = Math.max(1, parseInt($('#setLong').value) || DEFAULTS.longBreak);
  state.settings.sessionsBeforeLongBreak = Math.max(2, parseInt($('#setInterval').value) || DEFAULTS.sessionsBeforeLongBreak);
  state.settings.autoStartBreak         = $('#setAutoBreak').checked;
  state.settings.autoStartWork          = $('#setAutoWork').checked;

  persist();
  if (state.timer === 'idle') resetTimer();
  updateUI();
}

// ── Events ──────────────────────────────────────────────────────
function bindEvents() {
  btnStart.addEventListener('click', startTimer);
  btnPause.addEventListener('click', pauseTimer);
  btnResume.addEventListener('click', resumeTimer);
  btnReset.addEventListener('click', resetTimer);

  taskInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addTask(); });
  btnAddTask.addEventListener('click', addTask);

  settingsToggle.addEventListener('click', toggleSettings);
  btnSave.addEventListener('click', saveSettings);
}

// ── Boot ────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
