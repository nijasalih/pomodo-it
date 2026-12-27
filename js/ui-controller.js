/* Pomodo It — Unified UIController
 * Connects TimerEngine, StoreRepository, AlertAudioService, GuidedBreak, and AnalyticsAggregator.
 * Classic ordered IIFE attached to window.PomodoIt.UIController.
 */
(function (root) {
  'use strict';

  var RING_RADIUS = 76;
  var RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  var FOCUS_BAR_MIN_MS = 320;
  var FOCUS_BAR_EXP_MS = 260;
  var FOCUS_BAR_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  var SCROLL_MINIMIZE_Y = 120;
  var SCROLL_EXPAND_Y = 56;
  var DOCK_EDGE_MARGIN = 16;
  var DOCK_MOBILE_BOTTOM_INSET = 76;
  var DOCK_DESKTOP_BOTTOM_INSET = 96;
  var DOCK_DRAG_THRESHOLD_PX = 8;
  var DOCK_SNAP_MS = 300;
  var DOCK_SWING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

  function clampNum(val, min, max) {
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function computeEdgeSnap(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var vw = Math.max(0, Number(o.viewportW) || 0);
    var vh = Math.max(0, Number(o.viewportH) || 0);
    var pw = Math.max(0, Number(o.panelW) || 0);
    var ph = Math.max(0, Number(o.panelH) || 0);
    var margin = typeof o.margin === 'number' && isFinite(o.margin) ? Math.max(0, o.margin) : DOCK_EDGE_MARGIN;
    var bottomInset = typeof o.bottomInset === 'number' && isFinite(o.bottomInset) ? Math.max(margin, o.bottomInset) : margin;

    var minX = margin;
    var maxX = Math.max(minX, vw - pw - margin);
    var minY = margin;
    var maxY = Math.max(minY, vh - ph - bottomInset);

    var x = typeof o.x === 'number' && isFinite(o.x) ? o.x : maxX;
    var y = typeof o.y === 'number' && isFinite(o.y) ? o.y : maxY;
    var vx = typeof o.vx === 'number' && isFinite(o.vx) ? clampNum(o.vx, -1.2, 1.2) : 0;
    var vy = typeof o.vy === 'number' && isFinite(o.vy) ? clampNum(o.vy, -1.2, 1.2) : 0;

    // Project lightly along swing velocity so interactive flicks carry across edges
    var projX = clampNum(x + vx * 120, minX, maxX);
    var projY = clampNum(y + vy * 120, minY, maxY);

    var dLeft = Math.abs(projX - minX);
    var dRight = Math.abs(maxX - projX);
    var dTop = Math.abs(projY - minY);
    var dBottom = Math.abs(maxY - projY);

    var edge = 'right';
    var minDist = dRight;
    if (dLeft < minDist) { minDist = dLeft; edge = 'left'; }
    if (dTop < minDist) { minDist = dTop; edge = 'top'; }
    if (dBottom < minDist) { minDist = dBottom; edge = 'bottom'; }

    var snapX = projX;
    var snapY = projY;
    if (edge === 'left') snapX = minX;
    else if (edge === 'right') snapX = maxX;
    else if (edge === 'top') snapY = minY;
    else snapY = maxY;

    return { edge: edge, x: Math.round(snapX), y: Math.round(snapY) };
  }

  var PHASE_META = {
    focus: { label: 'Focus', doneLabel: 'Focus Done', startLabel: 'Start Focus' },
    shortBreak: { label: 'Short Break', doneLabel: 'Break Done', startLabel: 'Start Break' },
    longBreak: { label: 'Long Break', doneLabel: 'Long Break Done', startLabel: 'Start Long Break' }
  };

  var PALETTES = [
    { id: 'android-dark', group: 'platform', label: 'Android Dark', themeColor: '#000000', dots: ['#12161c', '#a8c7fa', '#7fdab8', '#d0bcff'] },
    { id: 'android-light', group: 'platform', label: 'Android Light', themeColor: '#f7f9fc', dots: ['#f7f9fc', '#0b57d0', '#006b54', '#6750a4'] },
    { id: 'apple-dark', group: 'platform', label: 'Apple Dark', themeColor: '#000000', dots: ['#1c1c1e', '#ff453a', '#30d158', '#64d2ff'] },
    { id: 'apple-light', group: 'platform', label: 'Apple Light', themeColor: '#f4f4f6', dots: ['#f4f4f6', '#d70015', '#1e7e34', '#0066cc'] },
    { id: 'crimson-dusk', group: 'classic', label: 'Crimson Dusk', themeColor: '#000000', dots: ['#000000', '#ff6b6b', '#2dd4bf', '#a78bfa'] },
    { id: 'mono-oled', group: 'classic', label: 'Mono OLED', themeColor: '#000000', dots: ['#000000', '#ffffff', '#a3a3a3', '#525252'] },
    { id: 'nordic-sage', group: 'classic', label: 'Nordic Sage', themeColor: '#000000', dots: ['#000000', '#7ec4a8', '#8ab4c9', '#e0b370'] },
    { id: 'ocean-pulse', group: 'classic', label: 'Ocean Pulse', themeColor: '#000000', dots: ['#000000', '#38bdf8', '#34d399', '#818cf8'] },
    { id: 'amber-terminal', group: 'classic', label: 'Amber Terminal', themeColor: '#000000', dots: ['#000000', '#f59e0b', '#84cc16', '#fb923c'] },
    { id: 'paper-light', group: 'classic', label: 'Paper Light', themeColor: '#f6f4ef', dots: ['#f6f4ef', '#d94848', '#0d9488', '#6d28d9'] }
  ];

  var CANCEL_REASONS = ['Notification', 'Urgent Call', 'Fatigue', 'Meeting', 'Blocked', 'Other'];

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatMMSS(totalSeconds) {
    var sec = Math.max(0, Math.floor(totalSeconds));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return pad2(m) + ':' + pad2(s);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function iconSvg(name) {
    var path = '';
    if (name === 'check') {
      path = '<polyline points="20 6 9 17 4 12"></polyline>';
    } else if (name === 'edit') {
      path = '<path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>';
    } else if (name === 'close') {
      path = '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>';
    } else if (name === 'timer') {
      path = '<circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l2.5 2"></path><path d="M9 2h6"></path>';
    } else if (name === 'tasks') {
      path = '<path d="M9 6h11"></path><path d="M9 12h11"></path><path d="M9 18h11"></path><polyline points="4 6 5 7 7 5"></polyline><polyline points="4 12 5 13 7 11"></polyline><polyline points="4 18 5 19 7 17"></polyline>';
    } else if (name === 'stats') {
      path = '<line x1="6" y1="20" x2="6" y2="14"></line><line x1="12" y1="20" x2="12" y2="8"></line><line x1="18" y1="20" x2="18" y2="4"></line>';
    } else if (name === 'settings') {
      path = '<circle cx="12" cy="12" r="3"></circle><path d="M12 2v3"></path><path d="M12 19v3"></path><path d="M4.9 4.9l2.1 2.1"></path><path d="M17 17l2.1 2.1"></path><path d="M2 12h3"></path><path d="M19 12h3"></path><path d="M4.9 19.1L7 17"></path><path d="M17 7l2.1-2.1"></path>';
    } else if (name === 'sound') {
      path = '<path d="M11 5L6 9H3v6h3l5 4V5z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 5a10 10 0 0 1 0 14"></path>';
    } else if (name === 'wellness') {
      path = '<path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"></path>';
    } else if (name === 'eye') {
      path = '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"></path><circle cx="12" cy="12" r="2.5"></circle>';
    } else if (name === 'stretch') {
      path = '<circle cx="12" cy="5" r="2"></circle><path d="M5 10l7 2 7-2"></path><path d="M12 12v4l-3 5"></path><path d="M12 16l3 5"></path>';
    } else if (name === 'sparkle') {
      path = '<path d="M12 3l2 5.5L19.5 11 14 13l-2 5.5L10 13l-5.5-2L10 8.5z"></path>';
    }
    return '<svg class="svg-icon" viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>';
  }

  function formatShortTime(tsMs) {
    if (typeof tsMs !== 'number' || !isFinite(tsMs)) return '';
    var d = new Date(tsMs);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function makeId() {
    return 't-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function paletteById(id) {
    for (var i = 0; i < PALETTES.length; i++) {
      if (PALETTES[i].id === id) return PALETTES[i];
    }
    return paletteByIdFallback();
  }

  function paletteByIdFallback() {
    for (var i = 0; i < PALETTES.length; i++) {
      if (PALETTES[i].id === 'crimson-dusk') return PALETTES[i];
    }
    return PALETTES[0];
  }

  function applyPalette(paletteId) {
    var p = paletteById(paletteId);
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-palette', p.id);
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', p.themeColor);
    }
    return p.id;
  }

  function registerServiceWorker(Audio) {
    try {
      if (!Audio.isFileProtocol() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      }
    } catch (_err) {
      // Ignore registration failures in restricted environments.
    }
  }

  function mount(rootEl) {
    if (!rootEl) return null;
    var Engine = root.PomodoIt.TimerEngine;
    var Store = root.PomodoIt.StoreRepository;
    var Audio = root.PomodoIt.AlertAudioService;
    var Guided = root.PomodoIt.GuidedBreak;
    var Analytics = root.PomodoIt.AnalyticsAggregator;
    var Prompt = root.PomodoIt.PromptEngine || null;

    var VALID_PAGES = { focus: true, tasks: true, stats: true, settings: true };
    function parseHash(hash) {
      if (Prompt && typeof Prompt.parsePageFromHash === 'function') {
        return Prompt.parsePageFromHash(hash);
      }
      var cleaned = String(hash || '').replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
      if (cleaned === 'sec-focus' || cleaned === 'sec-break') return 'focus';
      if (cleaned === 'sec-tasks') return 'tasks';
      if (cleaned === 'sec-stats') return 'stats';
      if (cleaned === 'sec-settings') return 'settings';
      return Object.prototype.hasOwnProperty.call(VALID_PAGES, cleaned) ? cleaned : 'focus';
    }

    var bootNow = Date.now();
    var todayKey = Engine.formatDayKey(bootNow);
    var data = Store.load();
    var state = Engine.sanitizeState(data.timer);
    data.timer = state;

    var didMutateOnBoot = false;
    var dayCheck = Store.resetDayIfNeeded(data, todayKey);
    if (dayCheck.changed) {
      data = dayCheck.data;
      state = Engine.sanitizeState(data.timer);
      didMutateOnBoot = true;
    }
    if (dayCheck.dayChanged) {
      state = Engine.dispatch(state, { type: 'RESET_DAY' }, bootNow).state;
      didMutateOnBoot = true;
    }

    // Sync active task from store into timer state cleanly.
    if (data.activeTaskId && !state.activeTaskId) {
      state = Engine.dispatch(state, { type: 'SET_ACTIVE_TASK', taskId: data.activeTaskId }, bootNow).state;
    }

    var preBootPhase = state.phase;
    var preBootStatus = state.phaseStatus;
    var preBootAlarm = state.alarmActive;
    var bootTick = Engine.dispatch(state, { type: 'TICK' }, bootNow);
    var pendingBootEvents = bootTick.events || [];
    if (bootTick.state !== state || pendingBootEvents.length > 0) {
      state = bootTick.state;
      didMutateOnBoot = true;
    }

    data.settings.palette = applyPalette(data.settings.palette);

    if (!data.settings.reminders && Prompt && typeof Prompt.createDefaultReminderSettings === 'function') {
      data.settings.reminders = Prompt.createDefaultReminderSettings();
    }
    if (!Array.isArray(data.hydrationLogs)) data.hydrationLogs = [];
    if (!Array.isArray(data.wellnessLogs)) data.wellnessLogs = [];

    var breakCounter = 0;
    var stretchTipOffset = 0;
    var sessionSeq = 0;
    var tasksVersion = 1;
    var todayFocusCache = { dayKey: '', logCount: -1, lastEntryMs: -1, totalSec: 0 };
    var activeSessionWasIdle = state.phaseStatus === 'idle';
    var promptState = Prompt
      ? (typeof Prompt.hydrateState === 'function' ? Prompt.hydrateState(data.promptState, todayKey) : Prompt.createState(todayKey))
      : null;
    var currentRenderedPromptId = null;
    var promptEyeStartedAtMs = null;
    var promptEyeIntervalId = null;
    var promptEyeDone = false;
    var promptDemoOpen = false;
    var currentPage = parseHash(typeof window !== 'undefined' && window.location ? window.location.hash : '');
    var openSheet = null; // null | 'ambient' | 'wellness'
    var sheetTriggerEl = null;
    var editingTaskId = null;
    var selectedCancelReason = CANCEL_REASONS[0];
    var cancelModalOpen = false;
    var cancelTriggerEl = null;
    var lastDayKey = todayKey;
    var lastWakeLockDesired = null;
    var storageSaveFailed = false;
    var lastStatusKey = pendingBootEvents.length > 0
      ? preBootPhase + '|' + preBootStatus + '|' + preBootAlarm
      : state.phase + '|' + state.phaseStatus + '|' + state.alarmActive;
    var lastRenderKey = '';
    var lastControlsKey = '';
    var lastCycleKey = '';
    var lastPresetKey = '';
    var lastMiniKey = '';
    var lastTasksKey = '';
    var lastStatsKey = '';
    var lastNotifStatus = '';
    var lastAmbientStateKey = '';
    var barAnimTimer = null;
    var barFallbackRaf = null;
    var scrollRafId = null;
    var activeBarAnim = null;
    var heroResizeObserver = null;
    var cachedHeroHeight = 0;
    var barMinimized = false;
    var dockOffsetX = 0;
    var dockOffsetY = 0;
    var dockEdge = null;
    var dockDragging = false;
    var dockPointerDown = false;
    var dockPointerId = null;
    var dockStartX = 0;
    var dockStartY = 0;
    var dockStartOffsetX = 0;
    var dockStartOffsetY = 0;
    var dockBaseLeft = 0;
    var dockBaseTop = 0;
    var dockPanelW = 0;
    var dockPanelH = 0;
    var dockLastX = 0;
    var dockLastY = 0;
    var dockLastTime = 0;
    var dockVx = 0;
    var dockVy = 0;
    var dockPendingX = 0;
    var dockPendingY = 0;
    var dockRafId = null;
    var dockSnapTimer = null;
    var activeDockAnim = null;
    var suppressNextRingClick = false;
    var suppressClickTimer = null;

    var fileNoticeHtml = Audio.isFileProtocol()
      ? [
          '<div class="caveat-banner" data-file-notice role="note">',
          '  <span><strong>Offline file mode:</strong> Android Chrome restricts standalone PWA install icons and Service Worker notifications on <code>file://</code>. Timer, chimes, vibration, ambient audio, tasks, and stats still work locally.</span>',
          '  <button type="button" class="btn btn-ghost btn-sm" data-dismiss-notice>OK</button>',
          '</div>'
        ].join('\n')
      : '';

    rootEl.innerHTML = [
      '<main class="shell" data-phase="focus" data-status="idle" data-alarm="false" data-focus-bar="top" data-focus-bar-mode="auto" data-page="focus">',
      fileNoticeHtml,
      '  <div class="caveat-banner" data-storage-warning role="alert" hidden>',
      '    <span><strong>Storage full or blocked:</strong> Changes could not be saved locally. Free browser storage or allow site data so sessions are not lost.</span>',
      '  </div>',
      '  <div class="app-top-row" data-top-row>',
      '    <header class="brand-bar" data-brand-bar>',
      '      <div class="brand-left">',
      '        <h1 class="brand-name">Pomodo It</h1>',
      '        <div class="cycle-dots" role="img" aria-label="Cycle 0 of 4"></div>',
      '      </div>',
      '      <div class="brand-right">',
      '        <span class="badge badge-strict" data-strict-badge hidden>Strict</span>',
      '        <span class="badge badge-debt" data-debt-badge hidden>Debt 0m</span>',
      '        <span class="badge badge-pending" data-pending-badge hidden>Next</span>',
      '        <button type="button" class="focus-bar-toggle-btn" data-toggle-minimize aria-pressed="true" aria-label="Auto-minimize focus bar to side on scroll" title="Toggle auto-minimize vs flush sticky top"><svg class="svg-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"></rect><line x1="4" y1="10" x2="20" y2="10"></line></svg></button>',
      '      </div>',
      '    </header>',
      '    <div class="focus-bar-slot" data-focus-bar-slot>',
      '    <section class="top-panel" aria-label="Pomodoro timer">',
      '    <div class="preset-row" role="group" aria-label="Timer presets" data-presets></div>',
      '    <div class="ring-row">',
      '      <div class="ring-stage">',
      '        <svg class="ring-svg" viewBox="0 0 180 180" aria-hidden="true">',
      '          <circle class="ring-track" cx="90" cy="90" r="' + RING_RADIUS + '"></circle>',
      '          <circle class="ring-progress" cx="90" cy="90" r="' + RING_RADIUS + '" stroke-dasharray="' + RING_CIRCUMFERENCE.toFixed(2) + '" stroke-dashoffset="0"></circle>',
      '        </svg>',
      '        <div class="ring-center">',
      '          <div class="phase-pill" data-phase-pill>Focus</div>',
      '          <div class="clock-display" data-clock>25:00</div>',
      '          <div class="sub-status" data-sub-status>Manual start</div>',
      '        </div>',
      '      </div>',
      '      <div class="ring-side">',
      '        <button type="button" class="active-task-pill active-task-btn" data-jump-tasks aria-label="View or change active task">',
      '          <span class="active-task-label">Active Task</span>',
      '          <span class="active-task-name" data-active-task-name>No task selected</span>',
      '        </button>',
      '        <div class="quick-mini-controls" data-mini-controls></div>',
      '      </div>',
      '    </div>',
      '    <div class="controls" role="group" aria-label="Timer controls" data-controls></div>',
      '    <div class="stats-strip" aria-label="Today summary">',
      '      <span class="stat-item"><strong data-strip-pomos>0</strong> pomos</span>',
      '      <span class="stat-item"><strong data-strip-mins>0m</strong> focused</span>',
      '      <span class="stat-item"><strong data-strip-goal>0%</strong> goal</span>',
      '      <span class="stat-item"><strong data-strip-streak>0d</strong> streak</span>',
      '    </div>',
      '    <div class="focus-launchers" role="group" aria-label="Quick tools">',
      '      <button type="button" class="launcher-pill" data-open-ambient>' + iconSvg('sound') + '<span>Sound</span><span class="launcher-val" data-launcher-sound>Off</span></button>',
      '      <button type="button" class="launcher-pill" data-open-wellness>' + iconSvg('wellness') + '<span>Wellness</span><span class="launcher-val" data-launcher-water>0/8</span></button>',
      '    </div>',
      '    <div class="sr-only announcer" role="status" aria-live="polite" aria-atomic="true"></div>',
      '    </section>',
      '    </div>',
      '  </div>',
      '',
      '  <div class="content-stack">',
      '    <section id="sec-tasks" class="card section-anchor app-page" data-page-panel="tasks" aria-label="Tasks">',
      '      <div class="card-head">',
      '        <h2 class="card-title">Tasks</h2>',
      '        <span class="card-sub" data-task-lock-note></span>',
      '      </div>',
      '      <form class="task-form" data-task-form novalidate>',
      '        <label class="field">',
      '          <span class="field-label-row"><span>Task title</span><span class="field-check" data-task-title-valid hidden>' + iconSvg('check') + '</span></span>',
      '          <input class="input" type="text" name="title" placeholder="e.g. Draft sprint notes" maxlength="80" enterkeyhint="next" aria-describedby="task-title-err" />',
      '          <span class="field-error" id="task-title-err" data-task-title-error role="alert" hidden></span>',
      '        </label>',
      '        <label class="field">',
      '          <span>Tag (optional)</span>',
      '          <input class="input" type="text" name="tag" placeholder="e.g. Writing" maxlength="24" enterkeyhint="next" />',
      '        </label>',
      '        <label class="field">',
      '          <span class="field-label-row"><span>Estimated pomodoros</span><span class="field-check" data-task-est-valid hidden>' + iconSvg('check') + '</span></span>',
      '          <input class="input" type="number" inputmode="numeric" name="estPomos" min="1" max="99" value="1" aria-describedby="task-est-err" />',
      '          <span class="field-error" id="task-est-err" data-task-est-error role="alert" hidden></span>',
      '        </label>',
      '        <div class="task-form-actions">',
      '          <button type="submit" class="btn btn-primary btn-sm" data-task-submit>Add Task</button>',
      '          <button type="button" class="btn btn-ghost btn-sm" data-task-cancel-edit hidden>Cancel Edit</button>',
      '        </div>',
      '      </form>',
      '      <div class="task-list" data-task-list></div>',
      '    </section>',
      '',
      '    <section id="sec-stats" class="card section-anchor app-page" data-page-panel="stats" aria-label="Analytics and history">',
      '      <div class="card-head">',
      '        <h2 class="card-title">Stats &amp; History</h2>',
      '        <button type="button" class="btn btn-ghost btn-sm" data-reset-cycle>Reset Cycle</button>',
      '      </div>',
      '      <div class="goal-bar-wrap">',
      '        <div class="goal-bar-head"><span data-goal-text>0m / 120m goal</span><span data-goal-pct>0%</span></div>',
      '        <div class="goal-bar"><div class="goal-bar-fill" data-goal-fill style="width:0%"></div></div>',
      '      </div>',
      '      <div class="kpi-grid" data-kpi-grid></div>',
      '      <div class="wellness-summary-card" data-wellness-summary>',
      '        <div class="card-head">',
      '          <h3 class="card-title">Hydration &amp; Wellness Today</h3>',
      '          <div class="inline-actions">',
      '            <button type="button" class="btn btn-secondary btn-sm" data-quick-water>+1 Water</button>',
      '            <button type="button" class="btn btn-ghost btn-sm" data-stats-open-wellness>Tools</button>',
      '          </div>',
      '        </div>',
      '        <div class="kpi-grid" data-wellness-kpi></div>',
      '        <div class="log-list" data-wellness-log></div>',
      '      </div>',
      '      <div>',
      '        <p class="card-sub">Last 7 Days</p>',
      '        <div class="weekly-chart" data-weekly-chart></div>',
      '      </div>',
      '      <div>',
      '        <p class="card-sub">10-Week Activity Heatmap</p>',
      '        <div class="heatmap-wrap"><div class="heatmap-grid" data-heatmap></div></div>',
      '      </div>',
      '      <div>',
      '        <p class="card-sub">Tags (Focus Time)</p>',
      '        <div class="tag-list" data-tag-list></div>',
      '      </div>',
      '      <div>',
      '        <p class="card-sub">Recent Sessions</p>',
      '        <div class="log-list" data-session-log></div>',
      '      </div>',
      '      <div>',
      '        <p class="card-sub">Interruptions &amp; Pauses</p>',
      '        <div class="log-list" data-interruption-log></div>',
      '      </div>',
      '    </section>',
      '',
      '    <section id="sec-settings" class="card section-anchor app-page" data-page-panel="settings" aria-label="Settings">',
      '      <div class="card-head">',
      '        <h2 class="card-title">Settings</h2>',
      '        <span class="badge">Local only</span>',
      '      </div>',
      '      <div>',
      '        <p class="card-sub mb-2">Smart Pop-up Reminders</p>',
      '        <div class="toggle-row"><span>Hydration pop-up<small>Asks during focus and logs your yes / snooze / skip response.</small></span><label class="switch"><input type="checkbox" aria-label="Hydration reminder pop-up" data-rem-hydration /><span class="switch-track"></span></label></div>',
      '        <div class="toggle-row"><span>20-20-20 eye care pop-up<small>Close/open blink &amp; far-gaze tip with a 20s mini-timer.</small></span><label class="switch"><input type="checkbox" aria-label="Eye strain reminder pop-up" data-rem-eye /><span class="switch-track"></span></label></div>',
      '        <div class="toggle-row"><span>Break exercise tips<small>Shows stretch &amp; breathing cues whenever a break starts.</small></span><label class="switch"><input type="checkbox" aria-label="Break exercise tips pop-up" data-rem-break /><span class="switch-track"></span></label></div>',
      '        <div class="toggle-row"><span>Task nudge<small>Subtle prompt if you start focus without an active task.</small></span><label class="switch"><input type="checkbox" aria-label="Active task nudge" data-rem-task /><span class="switch-track"></span></label></div>',
      '        <div class="toggle-row"><span>Sound nudge<small>Subtle prompt if ambient audio is off at focus start.</small></span><label class="switch"><input type="checkbox" aria-label="Ambient sound nudge" data-rem-ambient /><span class="switch-track"></span></label></div>',
      '        <div class="settings-grid-3 mt-2">',
      '          <label class="field">Water (m)<input class="input" type="number" inputmode="numeric" min="5" max="120" data-rem-hydration-min /></label>',
      '          <label class="field">Eye care (m)<input class="input" type="number" inputmode="numeric" min="5" max="120" data-rem-eye-min /></label>',
      '          <label class="field">Snooze (m)<input class="input" type="number" inputmode="numeric" min="1" max="30" data-rem-snooze-min /></label>',
      '        </div>',
      '        <div class="btn-row mt-2">',
      '          <button type="button" class="btn btn-secondary btn-sm" data-preview-hydration>Test Water</button>',
      '          <button type="button" class="btn btn-secondary btn-sm" data-preview-eye>Test Eye</button>',
      '          <button type="button" class="btn btn-secondary btn-sm" data-preview-break>Test Break</button>',
      '        </div>',
      '      </div>',
      '      <hr class="divider" />',
      '      <div>',
      '        <p class="card-sub mb-2">Theme &amp; Palette</p>',
      '        <div class="palette-groups" data-palette-grid></div>',
      '      </div>',
      '      <hr class="divider" />',
      '      <div>',
      '        <p class="card-sub mb-2">Custom Durations (min) &amp; Cycle</p>',
      '        <div class="settings-grid-3">',
      '          <label class="field">Focus<input class="input" type="number" inputmode="numeric" min="1" max="180" data-cfg-focus aria-describedby="cfg-custom-err" /></label>',
      '          <label class="field">Short<input class="input" type="number" inputmode="numeric" min="1" max="60" data-cfg-short aria-describedby="cfg-custom-err" /></label>',
      '          <label class="field">Long<input class="input" type="number" inputmode="numeric" min="1" max="120" data-cfg-long aria-describedby="cfg-custom-err" /></label>',
      '        </div>',
      '        <div class="settings-grid-3 mt-2">',
      '          <label class="field">Long every<input class="input" type="number" inputmode="numeric" min="1" max="24" data-cfg-interval aria-describedby="cfg-custom-err" /></label>',
      '          <label class="field">Goal (min)<input class="input" type="number" inputmode="numeric" min="5" max="1440" data-cfg-goal aria-describedby="cfg-custom-err" /></label>',
      '          <label class="field">Water cups<input class="input" type="number" inputmode="numeric" min="1" max="32" data-cfg-hydration aria-describedby="cfg-custom-err" /></label>',
      '        </div>',
      '        <span class="field-error mt-2" id="cfg-custom-err" data-cfg-error role="alert" hidden></span>',
      '        <button type="button" class="btn btn-secondary btn-sm mt-2 w-full" data-apply-custom>Apply Custom Preset</button>',
      '      </div>',
      '      <hr class="divider" />',
      '      <div class="toggle-row">',
      '        <span>Minimize focus bar on scroll<small>Off = flush solid top bar with zero peeking edges.</small></span>',
      '        <label class="switch"><input type="checkbox" aria-label="Minimize focus bar on scroll" data-cfg-minimize /><span class="switch-track"></span></label>',
      '      </div>',
      '      <div class="toggle-row">',
      '        <span>Strict Mode<small data-strict-desc>Blocks Pause, task switch, active delete &amp; Reset Cycle during focus. Toggleable when idle.</small></span>',
      '        <label class="switch"><input type="checkbox" aria-label="Strict Mode" data-cfg-strict /><span class="switch-track"></span></label>',
      '      </div>',
      '      <hr class="divider" />',
      '      <div class="settings-grid-2">',
      '        <label class="field">Alarm Chime<select class="select" data-cfg-tone></select></label>',
      '        <div class="field">Preview<button type="button" class="btn btn-secondary w-full" data-preview-tone>Play Chime</button></div>',
      '      </div>',
      '      <div class="slider-row">',
      '        <label for="alarm-vol">Alarm Vol</label>',
      '        <input id="alarm-vol" type="range" min="0" max="100" step="5" data-cfg-alarm-vol />',
      '        <span data-cfg-alarm-vol-val>80%</span>',
      '      </div>',
      '      <div class="toggle-row"><span>Fade-in alarm</span><label class="switch"><input type="checkbox" aria-label="Fade-in alarm" data-cfg-fade /><span class="switch-track"></span></label></div>',
      '      <div class="toggle-row"><span>Repeat until dismissed</span><label class="switch"><input type="checkbox" aria-label="Repeat alarm until dismissed" data-cfg-repeat /><span class="switch-track"></span></label></div>',
      '      <div class="toggle-row"><span>Vibration patterns</span><label class="switch"><input type="checkbox" aria-label="Vibration patterns" data-cfg-vibrate /><span class="switch-track"></span></label></div>',
      '      <div class="toggle-row"><span>Screen Wake Lock<small>Recommended on Android Chrome while running.</small></span><label class="switch"><input type="checkbox" aria-label="Screen Wake Lock" data-cfg-wakelock /><span class="switch-track"></span></label></div>',
      '      <div class="toggle-row">',
      '        <span>Notifications<small data-notif-status>Not requested</small></span>',
      '        <button type="button" class="btn btn-secondary btn-sm" data-enable-notif>Enable</button>',
      '      </div>',
      '      <div class="note-box">Android Chrome Doze note: unlike native apps, PWAs cannot guarantee waking a frozen background tab to play sound. Keep Wake Lock enabled when reliable alarms matter. Data stays strictly in localStorage with no accounts or export.</div>',
      '    </section>',
      '  </div>',
      '',
      '  <aside class="prompt-toast" data-prompt-card data-prompt-type="" hidden>',
      '    <div class="prompt-head">',
      '      <div class="prompt-icon" data-prompt-icon>' + iconSvg('wellness') + '</div>',
      '      <div class="prompt-copy" role="status" aria-live="polite">',
      '        <strong class="prompt-title" data-prompt-title></strong>',
      '        <p class="prompt-body" data-prompt-body></p>',
      '      </div>',
      '      <span class="badge" data-prompt-badge hidden></span>',
      '    </div>',
      '    <div class="exercise-demo-wrap prompt-demo-wrap" data-prompt-demo hidden>',
      '      <div class="exercise-sprite-stage" aria-hidden="true">',
      '        <div class="exercise-sprite-wrap">',
      '          <img class="exercise-sprite-img" data-prompt-sprite alt="" loading="lazy" />',
      '        </div>',
      '      </div>',
      '      <span class="exercise-demo-caption" data-prompt-demo-caption>Follow the 4-step loop</span>',
      '    </div>',
      '    <div class="prompt-eye-timer" data-prompt-eye-wrap hidden>',
      '      <div class="gb-progress"><div class="gb-progress-fill" data-prompt-eye-fill style="width:0%"></div></div>',
      '      <button type="button" class="btn btn-secondary btn-sm" data-prompt-eye-start>Start 20s</button>',
      '    </div>',
      '    <div class="prompt-actions">',
      '      <button type="button" class="btn btn-primary btn-sm" data-prompt-accept>Yes</button>',
      '      <button type="button" class="btn btn-secondary btn-sm" data-prompt-demo-toggle aria-expanded="false" hidden>Show guide</button>',
      '      <button type="button" class="btn btn-secondary btn-sm" data-prompt-secondary hidden>More</button>',
      '      <button type="button" class="btn btn-secondary btn-sm" data-prompt-next hidden>Next tip</button>',
      '      <button type="button" class="btn btn-secondary btn-sm" data-prompt-snooze hidden>Snooze</button>',
      '      <button type="button" class="btn btn-ghost btn-sm" data-prompt-skip>Skip</button>',
      '    </div>',
      '  </aside>',
      '',
      '  <div class="modal-backdrop" data-ambient-sheet hidden>',
      '    <div class="modal-sheet modal-sheet-scroll" role="dialog" aria-modal="true" aria-label="Ambient soundscapes">',
      '      <div class="card-head">',
      '        <h2 class="card-title">Ambient Soundscapes</h2>',
      '        <div class="inline-actions">',
      '          <span class="badge" data-ambient-badge>Off</span>',
      '          <button type="button" class="btn btn-ghost btn-icon" data-close-sheet aria-label="Close ambient sound sheet">' + iconSvg('close') + '</button>',
      '        </div>',
      '      </div>',
      '      <div class="ambient-grid" data-ambient-grid></div>',
      '      <div class="slider-row">',
      '        <label for="ambient-vol">Volume</label>',
      '        <input id="ambient-vol" type="range" min="0" max="100" step="5" data-ambient-vol />',
      '        <span data-ambient-vol-val>35%</span>',
      '      </div>',
      '      <div class="toggle-row">',
      '        <span>Auto-pause on break<small>Stays active during focus overtime, resumes on next focus.</small></span>',
      '        <label class="switch"><input type="checkbox" aria-label="Auto-pause ambient sound on break" data-ambient-autopause /><span class="switch-track"></span></label>',
      '      </div>',
      '    </div>',
      '  </div>',
      '',
      '  <div class="modal-backdrop" data-wellness-sheet hidden>',
      '    <div class="modal-sheet modal-sheet-scroll" role="dialog" aria-modal="true" aria-label="Wellness and guided break tools">',
      '      <div class="card-head">',
      '        <h2 class="card-title">Wellness &amp; Recovery</h2>',
      '        <button type="button" class="btn btn-ghost btn-icon" data-close-sheet aria-label="Close wellness sheet">' + iconSvg('close') + '</button>',
      '      </div>',
      '      <div data-guided-break></div>',
      '    </div>',
      '  </div>',
      '',
      '  <div class="modal-backdrop" data-cancel-modal hidden>',
      '    <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="cancel-title">',
      '      <h3 id="cancel-title" class="card-title" data-cancel-title>Cancel Focus Session</h3>',
      '      <p class="card-sub" data-cancel-sub>Log an interruption reason. Cancelled focus logs actual time without advancing your cycle or task count.</p>',
      '      <div class="reason-chips" data-reason-chips></div>',
      '      <input class="input" type="text" placeholder="Optional note" aria-label="Optional interruption note" maxlength="60" data-reason-note />',
      '      <div class="btn-row">',
      '        <button type="button" class="btn btn-danger" data-confirm-cancel>Cancel Session</button>',
      '        <button type="button" class="btn btn-secondary" data-close-cancel>Keep Going</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '',
      '  <nav class="app-nav" aria-label="Main navigation">',
      '    <button type="button" class="app-nav-item" data-nav-page="focus" aria-current="page">' + iconSvg('timer') + '<span>Focus</span></button>',
      '    <button type="button" class="app-nav-item" data-nav-page="tasks">' + iconSvg('tasks') + '<span>Tasks</span></button>',
      '    <button type="button" class="app-nav-item" data-nav-page="stats">' + iconSvg('stats') + '<span>Stats</span></button>',
      '    <button type="button" class="app-nav-item" data-nav-page="settings">' + iconSvg('settings') + '<span>Settings</span></button>',
      '  </nav>',
      '</main>'
    ].join('\n');

    var el = {
      shell: rootEl.querySelector('.shell'),
      topRow: rootEl.querySelector('[data-top-row]'),
      brandBar: rootEl.querySelector('[data-brand-bar]'),
      cycleDots: rootEl.querySelector('.cycle-dots'),
      strictBadge: rootEl.querySelector('[data-strict-badge]'),
      debtBadge: rootEl.querySelector('[data-debt-badge]'),
      pendingBadge: rootEl.querySelector('[data-pending-badge]'),
      presets: rootEl.querySelector('[data-presets]'),
      progressCircle: rootEl.querySelector('.ring-progress'),
      phasePill: rootEl.querySelector('[data-phase-pill]'),
      clock: rootEl.querySelector('[data-clock]'),
      subStatus: rootEl.querySelector('[data-sub-status]'),
      activeTaskName: rootEl.querySelector('[data-active-task-name]'),
      miniControls: rootEl.querySelector('[data-mini-controls]'),
      controls: rootEl.querySelector('[data-controls]'),
      stripPomos: rootEl.querySelector('[data-strip-pomos]'),
      stripMins: rootEl.querySelector('[data-strip-mins]'),
      stripGoal: rootEl.querySelector('[data-strip-goal]'),
      stripStreak: rootEl.querySelector('[data-strip-streak]'),
      announcer: rootEl.querySelector('.announcer'),
      taskForm: rootEl.querySelector('[data-task-form]'),
      taskTitleErr: rootEl.querySelector('[data-task-title-error]'),
      taskTitleValid: rootEl.querySelector('[data-task-title-valid]'),
      taskEstErr: rootEl.querySelector('[data-task-est-error]'),
      taskEstValid: rootEl.querySelector('[data-task-est-valid]'),
      taskSubmit: rootEl.querySelector('[data-task-submit]'),
      taskCancelEdit: rootEl.querySelector('[data-task-cancel-edit]'),
      taskList: rootEl.querySelector('[data-task-list]'),
      taskLockNote: rootEl.querySelector('[data-task-lock-note]'),
      ambientBadge: rootEl.querySelector('[data-ambient-badge]'),
      ambientGrid: rootEl.querySelector('[data-ambient-grid]'),
      ambientVol: rootEl.querySelector('[data-ambient-vol]'),
      ambientVolVal: rootEl.querySelector('[data-ambient-vol-val]'),
      ambientAutoPause: rootEl.querySelector('[data-ambient-autopause]'),
      guidedBreak: rootEl.querySelector('[data-guided-break]'),
      resetCycleBtn: rootEl.querySelector('[data-reset-cycle]'),
      goalText: rootEl.querySelector('[data-goal-text]'),
      goalPct: rootEl.querySelector('[data-goal-pct]'),
      goalFill: rootEl.querySelector('[data-goal-fill]'),
      kpiGrid: rootEl.querySelector('[data-kpi-grid]'),
      weeklyChart: rootEl.querySelector('[data-weekly-chart]'),
      heatmap: rootEl.querySelector('[data-heatmap]'),
      tagList: rootEl.querySelector('[data-tag-list]'),
      sessionLog: rootEl.querySelector('[data-session-log]'),
      interruptionLog: rootEl.querySelector('[data-interruption-log]'),
      paletteGrid: rootEl.querySelector('[data-palette-grid]'),
      cfgFocus: rootEl.querySelector('[data-cfg-focus]'),
      cfgShort: rootEl.querySelector('[data-cfg-short]'),
      cfgLong: rootEl.querySelector('[data-cfg-long]'),
      cfgInterval: rootEl.querySelector('[data-cfg-interval]'),
      cfgGoal: rootEl.querySelector('[data-cfg-goal]'),
      cfgHydration: rootEl.querySelector('[data-cfg-hydration]'),
      cfgError: rootEl.querySelector('[data-cfg-error]'),
      applyCustomBtn: rootEl.querySelector('[data-apply-custom]'),
      toggleMinimizeBtn: rootEl.querySelector('[data-toggle-minimize]'),
      cfgMinimize: rootEl.querySelector('[data-cfg-minimize]'),
      cfgStrict: rootEl.querySelector('[data-cfg-strict]'),
      cfgTone: rootEl.querySelector('[data-cfg-tone]'),
      previewToneBtn: rootEl.querySelector('[data-preview-tone]'),
      cfgAlarmVol: rootEl.querySelector('[data-cfg-alarm-vol]'),
      cfgAlarmVolVal: rootEl.querySelector('[data-cfg-alarm-vol-val]'),
      cfgFade: rootEl.querySelector('[data-cfg-fade]'),
      cfgRepeat: rootEl.querySelector('[data-cfg-repeat]'),
      cfgVibrate: rootEl.querySelector('[data-cfg-vibrate]'),
      cfgWakeLock: rootEl.querySelector('[data-cfg-wakelock]'),
      notifStatus: rootEl.querySelector('[data-notif-status]'),
      enableNotifBtn: rootEl.querySelector('[data-enable-notif]'),
      topPanel: rootEl.querySelector('.top-panel'),
      focusBarSlot: rootEl.querySelector('[data-focus-bar-slot]'),
      ringStage: rootEl.querySelector('.ring-stage'),
      cancelModal: rootEl.querySelector('[data-cancel-modal]'),
      cancelTitle: rootEl.querySelector('[data-cancel-title]'),
      cancelSub: rootEl.querySelector('[data-cancel-sub]'),
      reasonChips: rootEl.querySelector('[data-reason-chips]'),
      reasonNote: rootEl.querySelector('[data-reason-note]'),
      confirmCancelBtn: rootEl.querySelector('[data-confirm-cancel]'),
      closeCancelBtn: rootEl.querySelector('[data-close-cancel]'),
      fileNotice: rootEl.querySelector('[data-file-notice]'),
      dismissNoticeBtn: rootEl.querySelector('[data-dismiss-notice]'),
      storageWarning: rootEl.querySelector('[data-storage-warning]'),
      navButtons: rootEl.querySelectorAll('[data-nav-page]'),
      jumpTasksBtn: rootEl.querySelector('[data-jump-tasks]'),
      openAmbientBtn: rootEl.querySelector('[data-open-ambient]'),
      openWellnessBtn: rootEl.querySelector('[data-open-wellness]'),
      statsOpenWellnessBtn: rootEl.querySelector('[data-stats-open-wellness]'),
      quickWaterBtn: rootEl.querySelector('[data-quick-water]'),
      launcherSound: rootEl.querySelector('[data-launcher-sound]'),
      launcherWater: rootEl.querySelector('[data-launcher-water]'),
      wellnessKpi: rootEl.querySelector('[data-wellness-kpi]'),
      wellnessLog: rootEl.querySelector('[data-wellness-log]'),
      ambientSheet: rootEl.querySelector('[data-ambient-sheet]'),
      wellnessSheet: rootEl.querySelector('[data-wellness-sheet]'),
      closeSheetBtns: rootEl.querySelectorAll('[data-close-sheet]'),
      promptCard: rootEl.querySelector('[data-prompt-card]'),
      promptIcon: rootEl.querySelector('[data-prompt-icon]'),
      promptTitle: rootEl.querySelector('[data-prompt-title]'),
      promptBody: rootEl.querySelector('[data-prompt-body]'),
      promptBadge: rootEl.querySelector('[data-prompt-badge]'),
      promptDemo: rootEl.querySelector('[data-prompt-demo]'),
      promptSprite: rootEl.querySelector('[data-prompt-sprite]'),
      promptDemoCaption: rootEl.querySelector('[data-prompt-demo-caption]'),
      promptDemoToggle: rootEl.querySelector('[data-prompt-demo-toggle]'),
      promptEyeWrap: rootEl.querySelector('[data-prompt-eye-wrap]'),
      promptEyeFill: rootEl.querySelector('[data-prompt-eye-fill]'),
      promptEyeStart: rootEl.querySelector('[data-prompt-eye-start]'),
      promptAccept: rootEl.querySelector('[data-prompt-accept]'),
      promptSecondary: rootEl.querySelector('[data-prompt-secondary]'),
      promptNext: rootEl.querySelector('[data-prompt-next]'),
      promptSnooze: rootEl.querySelector('[data-prompt-snooze]'),
      promptSkip: rootEl.querySelector('[data-prompt-skip]'),
      contentStack: rootEl.querySelector('.content-stack'),
      appNav: rootEl.querySelector('.app-nav'),
      remHydration: rootEl.querySelector('[data-rem-hydration]'),
      remEye: rootEl.querySelector('[data-rem-eye]'),
      remBreak: rootEl.querySelector('[data-rem-break]'),
      remTask: rootEl.querySelector('[data-rem-task]'),
      remAmbient: rootEl.querySelector('[data-rem-ambient]'),
      remHydrationMin: rootEl.querySelector('[data-rem-hydration-min]'),
      remEyeMin: rootEl.querySelector('[data-rem-eye-min]'),
      remSnoozeMin: rootEl.querySelector('[data-rem-snooze-min]'),
      previewHydrationBtn: rootEl.querySelector('[data-preview-hydration]'),
      previewEyeBtn: rootEl.querySelector('[data-preview-eye]'),
      previewBreakBtn: rootEl.querySelector('[data-preview-break]')
    };

    var guidedHandle = Guided.mount(el.guidedBreak, {
      getHydration: function () {
        return { cups: data.hydration.cups, target: data.settings.hydrationTarget };
      },
      onHydrationChange: function (nextCups) {
        var prev = data.hydration.cups || 0;
        var clamped = Math.max(0, Math.floor(nextCups));
        var now = Date.now();
        var todayK = Engine.formatDayKey(now);
        data.hydration.cups = clamped;
        if (clamped > prev) {
          appendHydrationLog('yes', 'manual', clamped, now);
        } else if (clamped < prev && Array.isArray(data.hydrationLogs)) {
          var removeIdx = -1;
          for (var i = data.hydrationLogs.length - 1; i >= 0; i--) {
            var h = data.hydrationLogs[i];
            if (h && h.dayKey === todayK && h.response === 'yes') {
              if (h.source === 'manual') {
                removeIdx = i;
                break;
              }
              if (removeIdx === -1) removeIdx = i;
            }
          }
          if (removeIdx !== -1) {
            data.hydrationLogs.splice(removeIdx, 1);
          }
        }
        persist();
        syncLauncherBadges();
        lastStatsKey = '';
        renderStats(todayK);
      },
      onWellnessLog: function (entry) {
        if (!entry || !entry.kind) return;
        var now = Date.now();
        appendWellnessLog(entry.kind, entry.response || 'done', entry.detail || '', now);
        persist();
        lastStatsKey = '';
        renderStats(Engine.formatDayKey(now));
      },
      onEyeStart: function () {
        Audio.unlock();
      },
      onEyeComplete: function () {
        triggerEyeRestFeedback();
      }
    });

    function triggerEyeRestFeedback() {
      if (typeof Audio.notifyCue === 'function') {
        Audio.notifyCue({
          toneId: data.settings.chimeTone || 'chime',
          volume: data.settings.alarmVolume,
          fadeIn: false,
          vibrate: data.settings.vibrate
        });
      } else if (typeof Audio.previewTone === 'function') {
        Audio.previewTone(data.settings.chimeTone || 'chime', data.settings.alarmVolume, false);
      }
      announce('20-20-20 eye rest complete.');
    }

    function appendHydrationLog(response, source, cupsAfter, nowMs) {
      if (!Array.isArray(data.hydrationLogs)) data.hydrationLogs = [];
      data.hydrationLogs.push({
        id: 'h-' + Math.floor(nowMs).toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        atMs: nowMs,
        dayKey: Engine.formatDayKey(nowMs),
        response: response,
        source: source || 'prompt',
        cupsAfter: Math.max(0, Math.floor(cupsAfter || 0))
      });
      if (data.hydrationLogs.length > 200) {
        data.hydrationLogs = data.hydrationLogs.slice(data.hydrationLogs.length - 200);
      }
    }

    function appendWellnessLog(kind, response, detail, nowMs) {
      if (!Array.isArray(data.wellnessLogs)) data.wellnessLogs = [];
      data.wellnessLogs.push({
        id: 'w-' + Math.floor(nowMs).toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        atMs: nowMs,
        dayKey: Engine.formatDayKey(nowMs),
        kind: kind,
        response: response,
        detail: detail || ''
      });
      if (data.wellnessLogs.length > 200) {
        data.wellnessLogs = data.wellnessLogs.slice(data.wellnessLogs.length - 200);
      }
    }

    function syncLauncherBadges() {
      if (el.launcherWater) {
        el.launcherWater.textContent = (data.hydration.cups || 0) + '/' + (data.settings.hydrationTarget || 8);
      }
      if (el.launcherSound) {
        var ak = data.settings.ambientKind || 'off';
        el.launcherSound.textContent = ak === 'off' ? 'Off' : (ak.charAt(0).toUpperCase() + ak.slice(1));
      }
    }

    function setBackgroundInert(isModalOpen) {
      var targets = [el.brandBar, el.focusBarSlot, el.contentStack, el.appNav, el.promptCard];
      for (var i = 0; i < targets.length; i++) {
        var node = targets[i];
        if (!node) continue;
        if (isModalOpen) {
          if (node.setAttribute) {
            node.setAttribute('aria-hidden', 'true');
            node.setAttribute('inert', '');
          }
        } else {
          if (node.removeAttribute) {
            node.removeAttribute('aria-hidden');
            node.removeAttribute('inert');
          }
        }
      }
    }

    function getFocusableIn(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return [];
      var list = container.querySelectorAll('button:not([disabled]), input:not([disabled]):not([hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var node = list[i];
        if (node && !node.hidden) out.push(node);
      }
      return out;
    }

    function trapModalFocus(container, ev) {
      var focusables = getFocusableIn(container);
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      var active = typeof document !== 'undefined' ? document.activeElement : null;
      if (ev.shiftKey) {
        if (active === first || (container.contains && !container.contains(active))) {
          ev.preventDefault();
          if (typeof last.focus === 'function') last.focus();
        }
      } else {
        if (active === last || (container.contains && !container.contains(active))) {
          ev.preventDefault();
          if (typeof first.focus === 'function') first.focus();
        }
      }
    }

    function navigateTo(page, updateHash) {
      var target = Object.prototype.hasOwnProperty.call(VALID_PAGES, page) ? page : 'focus';
      var pageChanged = target !== currentPage;
      currentPage = target;
      if (el.shell && el.shell.setAttribute) {
        el.shell.setAttribute('data-page', target);
      }
      if (el.navButtons && el.navButtons.length) {
        for (var i = 0; i < el.navButtons.length; i++) {
          var btn = el.navButtons[i];
          var isCur = btn.getAttribute && btn.getAttribute('data-nav-page') === target;
          if (isCur) {
            btn.setAttribute('aria-current', 'page');
            if (btn.classList) btn.classList.add('is-active');
          } else {
            if (btn.removeAttribute) btn.removeAttribute('aria-current');
            if (btn.classList) btn.classList.remove('is-active');
          }
        }
      }
      if (updateHash !== false && typeof window !== 'undefined' && window.history && window.history.replaceState) {
        try {
          var nextHash = '#' + target;
          if (window.location.hash !== nextHash) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search + nextHash);
          }
        } catch (_err) {}
      }
      if (pageChanged) {
        cachedHeroHeight = 0;
        if (el.focusBarSlot && el.focusBarSlot.style) {
          el.focusBarSlot.style.minHeight = '';
        }
        resetDockPosition();
        setFocusBarMode(false, false);
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          try { window.scrollTo(0, 0); } catch (_err) {}
        }
      }
      measureHeroHeight();
      updatePanelOffset();
    }

    function openDrawerSheet(which, triggerEl) {
      openSheet = which === 'ambient' || which === 'wellness' ? which : null;
      sheetTriggerEl = triggerEl || (typeof document !== 'undefined' ? document.activeElement : null);
      if (el.ambientSheet) el.ambientSheet.hidden = openSheet !== 'ambient';
      if (el.wellnessSheet) el.wellnessSheet.hidden = openSheet !== 'wellness';
      if (openSheet === 'wellness') {
        guidedHandle.syncHydration();
      }
      setBackgroundInert(Boolean(openSheet));
      var activeDialog = openSheet === 'ambient' ? el.ambientSheet : (openSheet === 'wellness' ? el.wellnessSheet : null);
      if (activeDialog) {
        var focusTarget = activeDialog.querySelector ? activeDialog.querySelector('[data-close-sheet]') : null;
        if (focusTarget && typeof focusTarget.focus === 'function') {
          try { focusTarget.focus(); } catch (_err) {}
        }
      }
    }

    function closeDrawerSheet() {
      openSheet = null;
      if (el.ambientSheet) el.ambientSheet.hidden = true;
      if (el.wellnessSheet) el.wellnessSheet.hidden = true;
      setBackgroundInert(cancelModalOpen);
      if (sheetTriggerEl && typeof sheetTriggerEl.focus === 'function') {
        try { sheetTriggerEl.focus(); } catch (_err) {}
      }
      sheetTriggerEl = null;
    }

    function stopPromptEyeTimer() {
      if (promptEyeIntervalId !== null) {
        window.clearInterval(promptEyeIntervalId);
        promptEyeIntervalId = null;
      }
      promptEyeStartedAtMs = null;
    }

    function renderPromptEyeTimer(nowMs) {
      if (!el.promptEyeFill || !el.promptEyeStart) return;
      if (promptEyeDone) {
        el.promptEyeFill.style.width = '100%';
        el.promptEyeStart.textContent = 'Eyes rested';
        el.promptEyeStart.disabled = true;
        return;
      }
      if (promptEyeStartedAtMs === null) {
        el.promptEyeFill.style.width = '0%';
        el.promptEyeStart.textContent = 'Start 20s';
        el.promptEyeStart.disabled = false;
        return;
      }
      var eyeState = Guided.getEyeTimerRemaining(promptEyeStartedAtMs, nowMs);
      var elapsed = Math.max(0, Guided.EYE_REST_SEC - eyeState.remainingSec);
      el.promptEyeFill.style.width = Math.min(100, (elapsed / Guided.EYE_REST_SEC) * 100).toFixed(1) + '%';
      if (eyeState.done) {
        var justCompleted = !promptEyeDone;
        promptEyeDone = true;
        stopPromptEyeTimer();
        el.promptEyeStart.textContent = 'Eyes rested';
        el.promptEyeStart.disabled = true;
        if (justCompleted) triggerEyeRestFeedback();
      } else {
        el.promptEyeStart.textContent = eyeState.remainingSec + 's left';
        el.promptEyeStart.disabled = true;
      }
    }

    function startPromptEyeTimer() {
      Audio.unlock();
      stopPromptEyeTimer();
      promptEyeDone = false;
      promptEyeStartedAtMs = Guided.createEyeTimer(Date.now());
      renderPromptEyeTimer(promptEyeStartedAtMs);
      promptEyeIntervalId = window.setInterval(function () {
        renderPromptEyeTimer(Date.now());
      }, 250);
    }

    function syncPromptDemo(prompt) {
      var stretch = prompt && prompt.type === 'breakExercise' && prompt.stretch ? prompt.stretch : null;
      var canShow = Boolean(stretch && stretch.sprite);
      var isOpen = Boolean(promptDemoOpen && canShow);
      if (!canShow) promptDemoOpen = false;
      if (el.promptCard && el.promptCard.setAttribute) {
        el.promptCard.setAttribute('data-demo-open', isOpen ? 'true' : 'false');
      }
      if (el.promptDemoToggle) {
        el.promptDemoToggle.hidden = !canShow;
        el.promptDemoToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        el.promptDemoToggle.textContent = isOpen ? 'Hide guide' : 'Show guide';
      }
      if (el.promptDemo) {
        el.promptDemo.hidden = !isOpen;
      }
      if (el.promptDemoCaption) {
        if (isOpen && stretch) {
          var meta = stretch.title ? stretch.title + (stretch.duration ? ' · ' + stretch.duration : '') + ' — ' : '';
          el.promptDemoCaption.textContent = meta + 'Follow the 4-step loop';
        } else {
          el.promptDemoCaption.textContent = 'Follow the 4-step loop';
        }
      }
      if (el.promptSprite) {
        if (isOpen) {
          if (el.promptSprite.getAttribute('src') !== stretch.sprite) {
            el.promptSprite.setAttribute('src', stretch.sprite);
          }
          el.promptSprite.setAttribute('alt', (stretch.title || 'Exercise') + ' step-by-step animation');
        } else {
          if (el.promptSprite.removeAttribute) el.promptSprite.removeAttribute('src');
          el.promptSprite.setAttribute('alt', '');
        }
      }
    }

    function renderPromptCard(prompt) {
      if (!el.promptCard) return;
      if (!prompt) {
        if (currentRenderedPromptId !== null) {
          currentRenderedPromptId = null;
          stopPromptEyeTimer();
          promptEyeDone = false;
        }
        promptDemoOpen = false;
        syncPromptDemo(null);
        el.promptCard.hidden = true;
        el.promptCard.setAttribute('data-prompt-type', '');
        return;
      }

      var isNew = prompt.id !== currentRenderedPromptId;
      currentRenderedPromptId = prompt.id;
      if (isNew) {
        stopPromptEyeTimer();
        promptEyeDone = false;
        promptDemoOpen = false;
      }

      el.promptCard.hidden = false;
      el.promptCard.setAttribute('data-prompt-type', prompt.type);
      if (el.promptTitle) el.promptTitle.textContent = prompt.title || '';
      if (el.promptBody) el.promptBody.textContent = prompt.body || '';

      var iconName = 'sparkle';
      if (prompt.type === 'hydration') iconName = 'wellness';
      else if (prompt.type === 'eyeStrain') iconName = 'eye';
      else if (prompt.type === 'breakExercise') iconName = 'stretch';
      else if (prompt.type === 'taskNudge') iconName = 'tasks';
      else if (prompt.type === 'ambientNudge') iconName = 'sound';
      if (el.promptIcon) el.promptIcon.innerHTML = iconSvg(iconName);

      if (el.promptBadge) {
        if (prompt.type === 'hydration') {
          el.promptBadge.textContent = (data.hydration.cups || 0) + ' / ' + (data.settings.hydrationTarget || 8);
          el.promptBadge.hidden = false;
        } else if (prompt.type === 'breakExercise' && prompt.stretch && prompt.stretch.duration) {
          el.promptBadge.textContent = prompt.stretch.duration;
          el.promptBadge.hidden = false;
        } else {
          el.promptBadge.hidden = true;
        }
      }

      if (el.promptEyeWrap) {
        el.promptEyeWrap.hidden = !prompt.hasMiniTimer;
        if (prompt.hasMiniTimer && isNew) renderPromptEyeTimer(Date.now());
      }
      syncPromptDemo(prompt);

      if (el.promptAccept) el.promptAccept.textContent = prompt.ctaAccept || 'Done';
      if (el.promptSecondary) {
        if (prompt.ctaSecondary) {
          el.promptSecondary.textContent = prompt.ctaSecondary;
          el.promptSecondary.hidden = false;
        } else {
          el.promptSecondary.hidden = true;
        }
      }
      if (el.promptNext) {
        if (prompt.type === 'breakExercise' && prompt.ctaNext) {
          el.promptNext.textContent = prompt.ctaNext;
          el.promptNext.hidden = false;
        } else {
          el.promptNext.hidden = true;
        }
      }
      if (el.promptSnooze) {
        if (prompt.ctaSnooze) {
          el.promptSnooze.textContent = prompt.ctaSnooze;
          el.promptSnooze.hidden = false;
        } else {
          el.promptSnooze.hidden = true;
        }
      }
      if (el.promptSkip) {
        if (prompt.ctaDismiss) {
          el.promptSkip.textContent = prompt.ctaDismiss;
          el.promptSkip.hidden = false;
        } else {
          el.promptSkip.hidden = true;
        }
      }
    }

    function getPromptReminders() {
      if (Prompt && typeof Prompt.sanitizeReminderSettings === 'function') {
        return Prompt.sanitizeReminderSettings(data.settings.reminders);
      }
      return data.settings.reminders || {};
    }

    function getTodayFocusSeconds(dayKey) {
      var len = data.sessionLogs.length;
      var lastEntry = len > 0 ? data.sessionLogs[len - 1] : null;
      var lastMs = lastEntry && typeof lastEntry.endedAtMs === 'number' ? lastEntry.endedAtMs : -1;
      if (
        todayFocusCache.dayKey === dayKey &&
        todayFocusCache.logCount === len &&
        todayFocusCache.lastEntryMs === lastMs
      ) {
        return todayFocusCache.totalSec;
      }
      var total = 0;
      for (var i = 0; i < len; i++) {
        var entry = data.sessionLogs[i];
        if (entry && entry.phase === 'focus' && entry.dayKey === dayKey && typeof entry.actualSeconds === 'number') {
          total += Math.max(0, entry.actualSeconds);
        }
      }
      todayFocusCache.dayKey = dayKey;
      todayFocusCache.logCount = len;
      todayFocusCache.lastEntryMs = lastMs;
      todayFocusCache.totalSec = total;
      return total;
    }

    function buildPromptContext(snap, nowMs) {
      var dayKey = Engine.formatDayKey(nowMs);
      var goalSec = Math.max(60, Math.round((data.settings.goalMinutes || 120) * 60));
      var todayFocusSec = getTodayFocusSeconds(dayKey);
      return {
        nowMs: nowMs,
        dayKey: dayKey,
        phase: snap.phase,
        phaseStatus: snap.phaseStatus,
        elapsedSeconds: snap.elapsedSeconds,
        sessionKey: snap.phase + '|' + sessionSeq,
        hasActiveTask: Boolean(state.activeTaskId && findTask(state.activeTaskId)),
        ambientKind: data.settings.ambientKind || 'off',
        hydrationCups: data.hydration.cups || 0,
        hydrationTarget: data.settings.hydrationTarget || 8,
        goalMet: todayFocusSec >= goalSec,
        breakIndex: breakCounter + stretchTipOffset,
        stretches: Guided.STRETCH_PROMPTS,
        reminders: getPromptReminders()
      };
    }

    function snapshotPromptStateForPersist() {
      if (!promptState) return null;
      if (Prompt && typeof Prompt.serializeState === 'function') {
        return Prompt.serializeState(promptState);
      }
      var copy = Object.assign({}, promptState);
      if (copy.activePrompt && copy.activePrompt.isPreview) {
        copy.activePrompt = null;
      }
      return copy;
    }

    function evaluatePrompts(snap, nowMs) {
      if (!Prompt || !promptState) return;
      var prevPromptId = promptState.activePrompt ? promptState.activePrompt.id : null;
      var res = Prompt.evaluate(promptState, buildPromptContext(snap, nowMs));
      promptState = res.state;
      var nextPromptId = res.prompt ? res.prompt.id : null;
      if (nextPromptId !== prevPromptId && !(res.prompt && res.prompt.isPreview)) {
        data.promptState = snapshotPromptStateForPersist();
        persist();
      }
      renderPromptCard(res.prompt);
    }

    function handlePromptAction(action) {
      if (!Prompt || !promptState || !promptState.activePrompt) return;
      var active = promptState.activePrompt;
      var isPreview = Boolean(active.isPreview);
      var now = Date.now();
      var dayKey = Engine.formatDayKey(now);
      var reminders = getPromptReminders();

      if (action === 'next' && active.type === 'breakExercise') {
        stretchTipOffset += 1;
        var stretches = Guided.STRETCH_PROMPTS || [];
        var nextIdx = stretches.length ? ((breakCounter + stretchTipOffset) % stretches.length) : 0;
        var updated = Prompt.buildPrompt('breakExercise', buildPromptContext(Engine.getSnapshot(state, now), now), nextIdx);
        if (isPreview) updated.isPreview = true;
        promptState.activePrompt = updated;
        renderPromptCard(updated);
        return;
      }

      if (action === 'secondary') {
        if (active.type === 'breakExercise') {
          openDrawerSheet('wellness');
          action = 'accept';
        } else if (active.type === 'goalReached') {
          navigateTo('stats');
          action = 'accept';
        }
      }

      if (!isPreview && action === 'accept' && active.type === 'hydration') {
        data.hydration.cups = Math.max(0, (data.hydration.cups || 0) + 1);
      }

      var resolved = Prompt.resolvePrompt(promptState, action, {
        nowMs: now,
        dayKey: dayKey,
        snoozeMin: reminders.snoozeMin || 5,
        cupsAfter: data.hydration.cups || 0
      });
      promptState = resolved.state;

      if (!isPreview) {
        data.promptState = snapshotPromptStateForPersist();
        if (resolved.logEvent && resolved.logEvent.entry) {
          if (resolved.logEvent.category === 'hydration') {
            if (!Array.isArray(data.hydrationLogs)) data.hydrationLogs = [];
            data.hydrationLogs.push(resolved.logEvent.entry);
            if (data.hydrationLogs.length > 200) data.hydrationLogs = data.hydrationLogs.slice(data.hydrationLogs.length - 200);
          } else if (resolved.logEvent.category === 'wellness') {
            if (!Array.isArray(data.wellnessLogs)) data.wellnessLogs = [];
            data.wellnessLogs.push(resolved.logEvent.entry);
            if (data.wellnessLogs.length > 200) data.wellnessLogs = data.wellnessLogs.slice(data.wellnessLogs.length - 200);
          }
          guidedHandle.syncHydration();
          syncLauncherBadges();
          lastStatsKey = '';
          renderStats(dayKey);
        }
        persist();
      }

      if (action === 'accept') {
        if (active.type === 'hydration') {
          announce(isPreview
            ? 'Preview hydration prompt accepted (not logged).'
            : 'Hydration logged: ' + (data.hydration.cups || 0) + ' of ' + (data.settings.hydrationTarget || 8) + ' cups.');
        } else if (active.type === 'taskNudge') {
          navigateTo('tasks');
        } else if (active.type === 'ambientNudge') {
          openDrawerSheet('ambient');
        }
      }

      renderPromptCard(null);
    }

    function triggerPreviewPrompt(type) {
      if (!Prompt || !promptState) return;
      var now = Date.now();
      var snap = Engine.getSnapshot(state, now);
      var ctx = buildPromptContext(snap, now);
      if (type === 'breakExercise') {
        ctx.phase = 'shortBreak';
      }
      var preview = Prompt.buildPrompt(type, ctx, breakCounter + stretchTipOffset);
      if (preview) preview.isPreview = true;
      promptState.activePrompt = preview;
      renderPromptCard(preview);
    }

    function findTask(id) {
      if (!id) return null;
      for (var i = 0; i < data.tasks.length; i++) {
        if (data.tasks[i].id === id) return data.tasks[i];
      }
      return null;
    }

    function activeTaskSnapshot() {
      var t = findTask(state.activeTaskId);
      return t ? { title: t.title, tag: t.tag || '' } : null;
    }

    function persist() {
      data.timer = state;
      data.activeTaskId = state.activeTaskId;
      data.promptState = snapshotPromptStateForPersist();
      var ok = Store.save(data);
      if (el.storageWarning) {
        el.storageWarning.hidden = Boolean(ok);
      }
      if (!ok && !storageSaveFailed) {
        storageSaveFailed = true;
        announce('Warning: unable to save data to local storage.');
      } else if (ok) {
        storageSaveFailed = false;
      }
      return ok;
    }

    function announce(text) {
      if (el.announcer && text) el.announcer.textContent = text;
    }

    function describeTransition(prevPhase, prevStatus, prevAlarm, nextSnap) {
      var meta = PHASE_META[nextSnap.phase] || PHASE_META.focus;
      if (nextSnap.phaseStatus === 'awaiting_start' && prevStatus !== 'awaiting_start') {
        return meta.doneLabel + '. Waiting for you to start ' + (PHASE_META[nextSnap.nextPhase] || PHASE_META.focus).label + '.';
      }
      if (nextSnap.phaseStatus === 'awaiting_start' && prevAlarm && !nextSnap.alarmActive) {
        return 'Alarm silenced. Overtime continues.';
      }
      if (nextSnap.phaseStatus === 'running' && (prevStatus === 'idle' || prevPhase !== nextSnap.phase)) {
        return meta.label + ' started.';
      }
      if (nextSnap.phaseStatus === 'running' && prevStatus === 'paused') return meta.label + ' resumed.';
      if (nextSnap.phaseStatus === 'paused' && prevStatus === 'running') return meta.label + ' paused.';
      if (nextSnap.phaseStatus === 'idle' && prevStatus !== 'idle') return meta.label + ' reset.';
      return '';
    }

    function syncAudioAndWakeLock(snap) {
      var aKey = snap.phase + '|' + snap.phaseStatus + '|' + data.settings.ambientKind + '|' + data.settings.ambientVolume + '|' + data.settings.autoPauseAmbientOnBreak;
      if (aKey !== lastAmbientStateKey) {
        lastAmbientStateKey = aKey;
        var effKind = Audio.syncAmbientForPhase(
          snap.phase,
          snap.phaseStatus,
          data.settings.autoPauseAmbientOnBreak,
          data.settings.ambientKind,
          data.settings.ambientVolume
        );
        el.ambientBadge.textContent = effKind === 'off'
          ? (data.settings.ambientKind !== 'off' && data.settings.autoPauseAmbientOnBreak ? 'Paused (break)' : 'Off')
          : effKind.charAt(0).toUpperCase() + effKind.slice(1);
        syncLauncherBadges();
      }
      var desiredWakeLock = Boolean(data.settings.wakeLock && snap.phaseStatus === 'running');
      if (desiredWakeLock !== lastWakeLockDesired) {
        lastWakeLockDesired = desiredWakeLock;
        Audio.setWakeLock(desiredWakeLock);
      }
    }

    function handleEvents(events, nextState) {
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (ev.type === 'phase_completed') {
          Audio.startAlarm(ev.phase, {
            toneId: data.settings.chimeTone,
            volume: data.settings.alarmVolume,
            fadeIn: data.settings.alarmFadeIn,
            repeat: data.settings.alarmRepeat,
            vibrate: data.settings.vibrate
          });
          var snap = Engine.getSnapshot(nextState, Date.now());
          Audio.notifyPhaseEnd(ev.phase, snap.nextPhase);
        } else if (ev.type === 'session_logged' && ev.log) {
          data.sessionLogs.push(ev.log);
          if (ev.log.phase === 'focus' && ev.log.status === 'completed' && ev.log.countsAsPomodoro) {
            var task = findTask(state.activeTaskId);
            if (task) {
              task.actualPomos = (task.actualPomos || 0) + 1;
              tasksVersion += 1;
            }
          }
        } else if (ev.type === 'interruption_logged' && ev.entry) {
          data.interruptionLogs.push(ev.entry);
        }
      }
    }

    function dispatchAction(action, opts) {
      var now = Date.now();
      var currentDayKey = Engine.formatDayKey(now);
      var dayChanged = false;
      var dayMutated = false;
      if (currentDayKey !== lastDayKey) {
        var dayRes = Store.resetDayIfNeeded(data, currentDayKey);
        lastDayKey = currentDayKey;
        dayChanged = dayRes.dayChanged;
        dayMutated = dayRes.changed;
        if (dayRes.changed) {
          data = dayRes.data;
          state = Engine.dispatch(state, { type: 'RESET_DAY' }, now).state;
          guidedHandle.syncHydration();
        }
      }

      var prevPhase = state.phase;
      var prevStatus = state.phaseStatus;
      var prevAlarm = state.alarmActive;

      var fullAction = Object.assign({}, action);
      if (
        (fullAction.type === 'ADVANCE' || fullAction.type === 'STOP_FLOWTIME' || fullAction.type === 'CANCEL') &&
        !fullAction.taskSnapshot
      ) {
        fullAction.taskSnapshot = activeTaskSnapshot();
      }

      var res = Engine.dispatch(state, fullAction, now);
      var changed = dayChanged || dayMutated || res.state !== state || res.events.length > 0;

      if (prevAlarm && !res.state.alarmActive) {
        Audio.stopAlarm();
      }

      // Process events using pre-transition activeTaskId for accurate task attribution!
      handleEvents(res.events, res.state);
      state = res.state;
      if (changed) persist();

      if (prevPhase !== state.phase && (state.phase === 'shortBreak' || state.phase === 'longBreak')) {
        breakCounter += 1;
        stretchTipOffset = 0;
      }
      if (prevPhase !== state.phase || (activeSessionWasIdle && state.phaseStatus === 'running')) {
        sessionSeq += 1;
      }
      activeSessionWasIdle = state.phaseStatus === 'idle';

      var snap = render(now);
      if (changed || fullAction.type === 'TICK') {
        syncAudioAndWakeLock(snap);
      }
      evaluatePrompts(snap, now);

      var nextStatusKey = snap.phase + '|' + snap.phaseStatus + '|' + snap.alarmActive;
      if (nextStatusKey !== lastStatusKey) {
        lastStatusKey = nextStatusKey;
        var msg = describeTransition(prevPhase, prevStatus, prevAlarm, snap);
        if (msg) announce(msg);
      }
      if (opts && opts.fromUser) Audio.unlock();
    }

    function openCancelModal(triggerEl) {
      cancelModalOpen = true;
      cancelTriggerEl = triggerEl || document.activeElement;
      selectedCancelReason = CANCEL_REASONS[0];
      el.reasonNote.value = '';
      var isBreak = state.phase === 'shortBreak' || state.phase === 'longBreak';
      el.cancelTitle.textContent = isBreak ? 'Cancel Break' : 'Cancel Focus Session';
      el.cancelSub.textContent = isBreak
        ? 'Cancel this break and return to ready state. Logged elapsed time is preserved.'
        : 'Log an interruption reason. Cancelled focus logs actual time without advancing your cycle or task count.';
      el.reasonChips.hidden = isBreak;
      el.reasonNote.hidden = isBreak;
      el.confirmCancelBtn.textContent = isBreak ? 'Cancel Break' : 'Cancel Session';
      if (!isBreak) renderReasonChips();
      el.cancelModal.hidden = false;
      setBackgroundInert(true);
      (isBreak ? el.confirmCancelBtn : el.reasonNote).focus();
    }

    function closeCancelModal() {
      cancelModalOpen = false;
      el.cancelModal.hidden = true;
      setBackgroundInert(Boolean(openSheet));
      if (cancelTriggerEl && typeof cancelTriggerEl.focus === 'function') {
        cancelTriggerEl.focus();
      }
      cancelTriggerEl = null;
    }

    function renderReasonChips() {
      el.reasonChips.innerHTML = '';
      CANCEL_REASONS.forEach(function (r) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip' + (selectedCancelReason === r ? ' is-active' : '');
        btn.setAttribute('aria-pressed', selectedCancelReason === r ? 'true' : 'false');
        btn.textContent = r;
        btn.addEventListener('click', function () {
          selectedCancelReason = r;
          renderReasonChips();
        });
        el.reasonChips.appendChild(btn);
      });
    }

    function updatePanelOffset() {
      if (!el.shell || !el.shell.style || !el.shell.style.setProperty) return;
      el.shell.style.setProperty('--panel-offset', '16px');
      if (!barMinimized) measureHeroHeight();
      else clampDockPositionOnResize();
    }

    function cancelDockRaf() {
      if (dockRafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(dockRafId);
      }
      dockRafId = null;
    }

    function clearDockSnapTimer() {
      if (dockSnapTimer !== null) {
        window.clearTimeout(dockSnapTimer);
        dockSnapTimer = null;
      }
    }

    function clearSuppressClickTimer() {
      if (suppressClickTimer !== null) {
        window.clearTimeout(suppressClickTimer);
        suppressClickTimer = null;
      }
    }

    function cancelActiveDockAnim() {
      var prev = activeDockAnim;
      activeDockAnim = null;
      if (prev && typeof prev.cancel === 'function') {
        try { prev.cancel(); } catch (_err) {}
      }
    }

    function getDockBottomInset() {
      return isDesktopDockViewport() ? DOCK_DESKTOP_BOTTOM_INSET : DOCK_MOBILE_BOTTOM_INSET;
    }

    function getViewportSize() {
      var vw = 0;
      var vh = 0;
      if (typeof window !== 'undefined') {
        if (typeof window.innerWidth === 'number') vw = window.innerWidth;
        if (typeof window.innerHeight === 'number') vh = window.innerHeight;
      }
      if (!vw && typeof document !== 'undefined' && document.documentElement) {
        vw = document.documentElement.clientWidth || 0;
      }
      if (!vh && typeof document !== 'undefined' && document.documentElement) {
        vh = document.documentElement.clientHeight || 0;
      }
      return { width: vw, height: vh };
    }

    function applyDockRestingTransform() {
      if (!el.topPanel || !el.topPanel.style) return;
      el.topPanel.style.transition = '';
      if (dockOffsetX === 0 && dockOffsetY === 0) {
        el.topPanel.style.transform = '';
      } else {
        el.topPanel.style.transform = 'translate3d(' + dockOffsetX + 'px, ' + dockOffsetY + 'px, 0)';
      }
    }

    function resetDockPosition() {
      cancelDockRaf();
      clearDockSnapTimer();
      clearSuppressClickTimer();
      cancelActiveDockAnim();
      dockDragging = false;
      dockPointerDown = false;
      dockPointerId = null;
      suppressNextRingClick = false;
      dockOffsetX = 0;
      dockOffsetY = 0;
      dockEdge = null;
      dockVx = 0;
      dockVy = 0;
      if (el.shell && el.shell.removeAttribute) {
        el.shell.removeAttribute('data-dock-dragging');
        el.shell.removeAttribute('data-dock-edge');
      }
      if (el.topPanel && el.topPanel.style) {
        el.topPanel.style.transform = '';
        el.topPanel.style.transition = '';
      }
    }

    function clampDockPositionOnResize() {
      if (!barMinimized || !el.topPanel || typeof el.topPanel.getBoundingClientRect !== 'function') return;
      if (dockOffsetX === 0 && dockOffsetY === 0 && !dockEdge) return;
      var vp = getViewportSize();
      if (!vp.width || !vp.height) return;
      var rect = el.topPanel.getBoundingClientRect();
      if (!rect || !rect.width || !rect.height) return;
      var baseLeft = rect.left - dockOffsetX;
      var baseTop = rect.top - dockOffsetY;
      var snap = computeEdgeSnap({
        x: rect.left,
        y: rect.top,
        vx: 0,
        vy: 0,
        viewportW: vp.width,
        viewportH: vp.height,
        panelW: rect.width,
        panelH: rect.height,
        margin: DOCK_EDGE_MARGIN,
        bottomInset: getDockBottomInset()
      });
      dockOffsetX = Math.round(snap.x - baseLeft);
      dockOffsetY = Math.round(snap.y - baseTop);
      dockEdge = snap.edge;
      if (el.shell && el.shell.setAttribute) {
        el.shell.setAttribute('data-dock-edge', snap.edge);
      }
      applyDockRestingTransform();
    }

    function isInteractiveDockControl(target) {
      var node = target;
      while (node && node !== el.topPanel) {
        if (node.classList && node.classList.contains('btn')) return true;
        if (node.tagName === 'BUTTON' && node.closest && node.closest('.controls')) return true;
        node = node.parentNode;
      }
      return false;
    }

    function flushDockDragFrame() {
      dockRafId = null;
      if (!dockDragging || !el.topPanel || !el.topPanel.style) return;
      var tilt = prefersReducedMotion() ? 0 : clampNum(dockVx * 8, -7, 7);
      var scale = prefersReducedMotion() ? 1 : 1.03;
      if (tilt === 0 && scale === 1) {
        el.topPanel.style.transform = 'translate3d(' + dockPendingX.toFixed(1) + 'px, ' + dockPendingY.toFixed(1) + 'px, 0)';
      } else {
        el.topPanel.style.transform = 'translate3d(' + dockPendingX.toFixed(1) + 'px, ' + dockPendingY.toFixed(1) + 'px, 0) rotate(' + tilt.toFixed(2) + 'deg) scale(' + scale + ')';
      }
    }

    function onDockPointerDown(ev) {
      if (!barMinimized || !el.topPanel) return;
      if (ev && ev.button !== undefined && ev.button !== 0) return;
      if (ev && ev.target && isInteractiveDockControl(ev.target)) return;
      if (typeof ev.clientX !== 'number' || typeof ev.clientY !== 'number') return;

      var rect = typeof el.topPanel.getBoundingClientRect === 'function' ? el.topPanel.getBoundingClientRect() : null;
      if (!rect || !rect.width || !rect.height) return;

      dockPointerDown = true;
      dockDragging = false;
      dockPointerId = ev.pointerId !== undefined ? ev.pointerId : null;
      dockStartX = ev.clientX;
      dockStartY = ev.clientY;
      dockStartOffsetX = dockOffsetX;
      dockStartOffsetY = dockOffsetY;
      dockBaseLeft = rect.left - dockOffsetX;
      dockBaseTop = rect.top - dockOffsetY;
      dockPanelW = rect.width;
      dockPanelH = rect.height;
      dockLastX = ev.clientX;
      dockLastY = ev.clientY;
      dockLastTime = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : Date.now();
      dockVx = 0;
      dockVy = 0;
      dockPendingX = dockOffsetX;
      dockPendingY = dockOffsetY;
    }

    function onDockPointerMove(ev) {
      if (!dockPointerDown || !barMinimized || !el.topPanel) return;
      if (dockPointerId !== null && ev.pointerId !== undefined && ev.pointerId !== dockPointerId) return;
      if (typeof ev.clientX !== 'number' || typeof ev.clientY !== 'number') return;

      var dx = ev.clientX - dockStartX;
      var dy = ev.clientY - dockStartY;

      if (!dockDragging) {
        if (Math.sqrt(dx * dx + dy * dy) < DOCK_DRAG_THRESHOLD_PX) return;
        dockDragging = true;
        suppressNextRingClick = true;
        clearSuppressClickTimer();
        cancelActiveDockAnim();
        clearDockSnapTimer();
        if (el.shell && el.shell.setAttribute) {
          el.shell.setAttribute('data-dock-dragging', 'true');
        }
        if (el.topPanel.setPointerCapture && dockPointerId !== null) {
          try { el.topPanel.setPointerCapture(dockPointerId); } catch (_err) {}
        }
      }

      if (ev.cancelable && typeof ev.preventDefault === 'function') ev.preventDefault();

      var nowT = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : Date.now();
      var dt = Math.max(8, nowT - dockLastTime);
      var instVx = (ev.clientX - dockLastX) / dt;
      var instVy = (ev.clientY - dockLastY) / dt;
      dockVx = dockVx * 0.45 + instVx * 0.55;
      dockVy = dockVy * 0.45 + instVy * 0.55;
      dockLastX = ev.clientX;
      dockLastY = ev.clientY;
      dockLastTime = nowT;

      var vp = getViewportSize();
      var minLeft = DOCK_EDGE_MARGIN;
      var maxLeft = Math.max(minLeft, vp.width - dockPanelW - DOCK_EDGE_MARGIN);
      var minTop = DOCK_EDGE_MARGIN;
      var maxTop = Math.max(minTop, vp.height - dockPanelH - getDockBottomInset());

      var desiredLeft = clampNum(dockBaseLeft + dockStartOffsetX + dx, minLeft, maxLeft);
      var desiredTop = clampNum(dockBaseTop + dockStartOffsetY + dy, minTop, maxTop);
      dockPendingX = desiredLeft - dockBaseLeft;
      dockPendingY = desiredTop - dockBaseTop;

      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        if (dockRafId === null) {
          dockRafId = window.requestAnimationFrame(flushDockDragFrame);
        }
      } else {
        flushDockDragFrame();
      }
    }

    function onDockPointerEnd(ev) {
      if (!dockPointerDown) return;
      if (dockPointerId !== null && ev && ev.pointerId !== undefined && ev.pointerId !== dockPointerId) return;

      var capturedId = dockPointerId;
      dockPointerDown = false;
      dockPointerId = null;

      if (el.topPanel && el.topPanel.releasePointerCapture && capturedId !== null) {
        try { el.topPanel.releasePointerCapture(capturedId); } catch (_err) {}
      }

      if (!dockDragging) return;

      dockDragging = false;
      cancelDockRaf();
      if (el.shell && el.shell.removeAttribute) {
        el.shell.removeAttribute('data-dock-dragging');
      }

      var curOffsetX = dockPendingX;
      var curOffsetY = dockPendingY;
      var curLeft = dockBaseLeft + curOffsetX;
      var curTop = dockBaseTop + curOffsetY;
      var vp = getViewportSize();
      var snap = computeEdgeSnap({
        x: curLeft,
        y: curTop,
        vx: dockVx,
        vy: dockVy,
        viewportW: vp.width,
        viewportH: vp.height,
        panelW: dockPanelW,
        panelH: dockPanelH,
        margin: DOCK_EDGE_MARGIN,
        bottomInset: getDockBottomInset()
      });

      var targetOffsetX = Math.round(snap.x - dockBaseLeft);
      var targetOffsetY = Math.round(snap.y - dockBaseTop);
      var startTilt = prefersReducedMotion() ? 0 : clampNum(dockVx * 8, -7, 7);
      var counterTilt = prefersReducedMotion() ? 0 : clampNum(-startTilt * 0.35, -2.5, 2.5);

      dockOffsetX = targetOffsetX;
      dockOffsetY = targetOffsetY;
      dockEdge = snap.edge;
      if (el.shell && el.shell.setAttribute) {
        el.shell.setAttribute('data-dock-edge', snap.edge);
      }

      clearSuppressClickTimer();
      suppressClickTimer = window.setTimeout(function () {
        suppressClickTimer = null;
        suppressNextRingClick = false;
      }, 60);

      var panel = el.topPanel;
      if (!panel || !panel.style) return;

      if (prefersReducedMotion()) {
        applyDockRestingTransform();
        return;
      }

      var fromTransform = 'translate3d(' + curOffsetX.toFixed(1) + 'px, ' + curOffsetY.toFixed(1) + 'px, 0) rotate(' + startTilt.toFixed(2) + 'deg) scale(1.03)';
      var settleTransform = 'translate3d(' + targetOffsetX + 'px, ' + targetOffsetY + 'px, 0) rotate(' + counterTilt.toFixed(2) + 'deg) scale(0.99)';
      var toTransform = 'translate3d(' + targetOffsetX + 'px, ' + targetOffsetY + 'px, 0) rotate(0deg) scale(1)';

      if (typeof panel.animate === 'function') {
        cancelActiveDockAnim();
        var anim = panel.animate(
          [
            { transform: fromTransform, offset: 0 },
            { transform: settleTransform, offset: 0.72 },
            { transform: toTransform, offset: 1 }
          ],
          {
            duration: DOCK_SNAP_MS,
            easing: DOCK_SWING_EASE,
            fill: 'none'
          }
        );
        activeDockAnim = anim;
        applyDockRestingTransform();
        anim.onfinish = function () {
          if (activeDockAnim !== anim) return;
          activeDockAnim = null;
          applyDockRestingTransform();
        };
        anim.oncancel = function () {
          if (activeDockAnim !== anim) return;
          activeDockAnim = null;
        };
        return;
      }

      // Compositor-only CSS transition fallback
      panel.style.transform = fromTransform;
      panel.style.transition = 'transform ' + DOCK_SNAP_MS + 'ms ' + DOCK_SWING_EASE;
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        dockRafId = window.requestAnimationFrame(function () {
          dockRafId = null;
          if (!el.topPanel || !el.topPanel.style) return;
          el.topPanel.style.transform = 'translate3d(' + targetOffsetX + 'px, ' + targetOffsetY + 'px, 0)';
        });
      }
      clearDockSnapTimer();
      dockSnapTimer = window.setTimeout(function () {
        dockSnapTimer = null;
        applyDockRestingTransform();
      }, DOCK_SNAP_MS);
    }

    function prefersReducedMotion() {
      try {
        return Boolean(
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
      } catch (_err) {
        return false;
      }
    }

    function isDesktopDockViewport() {
      try {
        return Boolean(
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(min-width: 900px)').matches
        );
      } catch (_err) {
        return false;
      }
    }

    function measureHeroHeight() {
      if (barMinimized || !el.topPanel) return cachedHeroHeight;
      var h = 0;
      if (typeof el.topPanel.offsetHeight === 'number' && el.topPanel.offsetHeight > 0) {
        h = el.topPanel.offsetHeight;
      } else if (typeof el.topPanel.getBoundingClientRect === 'function') {
        var r = el.topPanel.getBoundingClientRect();
        if (r && r.height > 0) h = r.height;
      }
      if (h > 0) cachedHeroHeight = Math.ceil(h);
      return cachedHeroHeight;
    }

    function clearBarAnimTimer() {
      if (barAnimTimer !== null) {
        window.clearTimeout(barAnimTimer);
        barAnimTimer = null;
      }
    }

    function cancelBarFallbackRaf() {
      if (barFallbackRaf !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(barFallbackRaf);
      }
      barFallbackRaf = null;
    }

    function cancelScrollRaf() {
      if (scrollRafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(scrollRafId);
      }
      scrollRafId = null;
    }

    function cancelActiveBarAnim() {
      var prev = activeBarAnim;
      activeBarAnim = null;
      if (prev && typeof prev.cancel === 'function') {
        try { prev.cancel(); } catch (_err) {}
      }
    }

    function readScrollY() {
      if (typeof window !== 'undefined') {
        if (typeof window.scrollY === 'number' && isFinite(window.scrollY)) return window.scrollY;
        if (typeof window.pageYOffset === 'number' && isFinite(window.pageYOffset)) return window.pageYOffset;
      }
      if (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.scrollTop === 'number') {
        return document.documentElement.scrollTop;
      }
      return 0;
    }

    function clearBarFlip() {
      clearBarAnimTimer();
      cancelBarFallbackRaf();
      cancelActiveBarAnim();
      if (el.shell && el.shell.removeAttribute) {
        el.shell.removeAttribute('data-bar-anim');
      }
      if (el.topPanel && el.topPanel.style) {
        el.topPanel.style.transition = '';
        el.topPanel.style.transform = '';
        el.topPanel.style.transformOrigin = '';
        el.topPanel.style.opacity = '';
        el.topPanel.style.borderRadius = '';
      }
    }

    function syncRingRestoreA11y(minimized) {
      if (!el.ringStage) return;
      if (minimized) {
        var clockTxt = el.clock ? el.clock.textContent : '';
        var phaseTxt = el.phasePill ? el.phasePill.textContent : '';
        var prefix = clockTxt ? (clockTxt + (phaseTxt ? ' ' + phaseTxt : '') + '. ') : '';
        el.ringStage.setAttribute('role', 'button');
        el.ringStage.setAttribute('aria-label', prefix + 'Scroll to top and expand timer');
        el.ringStage.tabIndex = 0;
      } else {
        if (el.ringStage.removeAttribute) {
          el.ringStage.removeAttribute('role');
          el.ringStage.removeAttribute('aria-label');
        }
        el.ringStage.tabIndex = -1;
      }
    }

    function setFocusBarMode(minimized, animate) {
      var nextMinimized = Boolean(minimized);
      var stateChanged = nextMinimized !== barMinimized;
      var shouldAnimate = Boolean(animate && stateChanged && !prefersReducedMotion());
      var panel = el.topPanel;
      var slot = el.focusBarSlot;

      if (!stateChanged && animate) return;

      // Lock layout slot height using cached hero height before leaving flow (prevents scroll jump).
      if (nextMinimized && !barMinimized && slot && slot.style) {
        var lockHeight = cachedHeroHeight > 0 ? cachedHeroHeight : measureHeroHeight();
        if (lockHeight > 0) {
          slot.style.minHeight = lockHeight + 'px';
        }
      }

      if (!nextMinimized && barMinimized) {
        resetDockPosition();
      }
      clearBarFlip();
      barMinimized = nextMinimized;
      if (el.shell) {
        el.shell.setAttribute('data-focus-bar', nextMinimized ? 'minimized' : 'top');
      }
      syncRingRestoreA11y(nextMinimized);

      if (!shouldAnimate || !panel) {
        if (!nextMinimized && slot && slot.style) {
          slot.style.minHeight = '';
          measureHeroHeight();
        }
        return;
      }

      var isDesktop = isDesktopDockViewport();
      var fromTransform;
      var fromOpacity;
      var origin;
      var durationMs;

      if (nextMinimized) {
        durationMs = FOCUS_BAR_MIN_MS;
        fromOpacity = 0;
        if (isDesktop) {
          fromTransform = 'translate3d(24px, 0, 0) scale(0.94)';
          origin = 'right center';
        } else {
          fromTransform = 'translate3d(0, 24px, 0) scale(0.92)';
          origin = 'right bottom';
        }
      } else {
        durationMs = FOCUS_BAR_EXP_MS;
        fromOpacity = 0.65;
        fromTransform = 'translate3d(0, -14px, 0) scale(0.975)';
        origin = 'top center';
      }

      if (el.shell) {
        el.shell.setAttribute('data-bar-anim', nextMinimized ? 'minimizing' : 'expanding');
      }
      if (panel.style) {
        panel.style.transformOrigin = origin;
      }

      // Preferred path: Web Animations API runs purely on the GPU compositor thread (zero main-thread jank).
      if (typeof panel.animate === 'function') {
        var anim = panel.animate(
          [
            { transform: fromTransform, opacity: fromOpacity },
            { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
          ],
          {
            duration: durationMs,
            easing: FOCUS_BAR_EASE,
            fill: 'none'
          }
        );
        activeBarAnim = anim;
        anim.onfinish = function () {
          if (activeBarAnim !== anim) return;
          activeBarAnim = null;
          clearBarFlip();
          if (!barMinimized && slot && slot.style) {
            slot.style.minHeight = '';
            measureHeroHeight();
          }
        };
        anim.oncancel = function () {
          if (activeBarAnim !== anim) return;
          activeBarAnim = null;
        };
        return;
      }

      // Fallback path: compositor-only CSS transition (transform + opacity only, never border-radius).
      if (!panel.style) return;
      panel.style.transition = 'transform ' + durationMs + 'ms ' + FOCUS_BAR_EASE + ', opacity ' + durationMs + 'ms ' + FOCUS_BAR_EASE;
      panel.style.transform = fromTransform;
      panel.style.opacity = String(fromOpacity);

      var hasRaf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
      if (hasRaf) {
        barFallbackRaf = window.requestAnimationFrame(function () {
          barFallbackRaf = null;
          if (!el.topPanel || !el.topPanel.style) return;
          el.topPanel.style.transform = 'translate3d(0, 0, 0) scale(1)';
          el.topPanel.style.opacity = '1';
        });
      }

      barAnimTimer = window.setTimeout(function () {
        barAnimTimer = null;
        clearBarFlip();
        if (!barMinimized && slot && slot.style) {
          slot.style.minHeight = '';
          measureHeroHeight();
        }
      }, durationMs);
    }

    function scrollToTopIfMinimized() {
      if (!barMinimized) return;
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        try {
          window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        } catch (_err) {
          window.scrollTo(0, 0);
        }
      }
    }

    function getFocusBarMode() {
      return data.settings.focusBarMode === 'sticky' ? 'sticky' : 'auto';
    }

    function syncFocusBarModeUI() {
      var mode = getFocusBarMode();
      var autoOn = mode === 'auto';
      if (el.shell) {
        el.shell.setAttribute('data-focus-bar-mode', mode);
      }
      if (el.toggleMinimizeBtn) {
        el.toggleMinimizeBtn.setAttribute('aria-pressed', autoOn ? 'true' : 'false');
        el.toggleMinimizeBtn.setAttribute(
          'aria-label',
          autoOn ? 'Auto-minimize to side enabled. Switch to flush sticky top bar.' : 'Flush sticky top bar enabled. Switch to auto-minimize to side.'
        );
      }
      if (el.cfgMinimize) {
        el.cfgMinimize.checked = autoOn;
      }
    }

    function applyFocusBarMode(nextMode, animate) {
      data.settings.focusBarMode = nextMode === 'sticky' ? 'sticky' : 'auto';
      syncFocusBarModeUI();
      if (data.settings.focusBarMode === 'sticky') {
        setFocusBarMode(false, animate);
      } else {
        syncFocusBarToScroll(animate);
      }
      updatePanelOffset();
      persist();
    }

    function syncFocusBarToScroll(animate) {
      if (getFocusBarMode() === 'sticky') {
        if (barMinimized) setFocusBarMode(false, animate);
        return;
      }
      var y = readScrollY();
      if (!barMinimized && y >= SCROLL_MINIMIZE_Y) {
        setFocusBarMode(true, animate);
      } else if (barMinimized && y <= SCROLL_EXPAND_Y) {
        setFocusBarMode(false, animate);
      }
    }

    function onScroll() {
      var hasRaf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
      if (!hasRaf) {
        syncFocusBarToScroll(true);
        return;
      }
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(function () {
        scrollRafId = null;
        syncFocusBarToScroll(true);
      });
    }

    function renderPresets(snap) {
      var key = snap.presetId + '|' + (snap.pendingPresetId || '');
      if (key === lastPresetKey) return;
      lastPresetKey = key;
      var defs = [
        { id: 'classic', label: 'Classic 25/5' },
        { id: 'deep', label: 'Deep 50/10' },
        { id: 'flowtime', label: 'Flowtime' },
        { id: 'custom', label: 'Custom' }
      ];
      el.presets.innerHTML = '';
      defs.forEach(function (p) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip' + (snap.presetId === p.id ? ' is-active' : '');
        btn.setAttribute('aria-pressed', snap.presetId === p.id ? 'true' : 'false');
        btn.textContent = p.label + (snap.pendingPresetId === p.id && snap.pendingPresetId !== snap.presetId ? ' •' : '');
        btn.addEventListener('click', function () {
          data.settings.presetId = p.id;
          persist();
          dispatchAction({
            type: 'SET_PRESET',
            presetId: p.id,
            durationsMin: p.id === 'custom' ? data.settings.customDurationsMin : undefined,
            longBreakInterval: p.id === 'custom' ? data.settings.longBreakInterval : undefined
          }, { fromUser: true });
        });
        el.presets.appendChild(btn);
      });
    }

    function renderCycleDots(completed, total) {
      var key = completed + '/' + total;
      if (key === lastCycleKey) return;
      lastCycleKey = key;
      var filled = Math.min(completed, total);
      var html = '';
      for (var i = 0; i < total; i++) {
        html += '<span class="cycle-dot' + (i < filled ? ' is-done' : '') + '"></span>';
      }
      el.cycleDots.innerHTML = html;
      el.cycleDots.setAttribute('aria-label', 'Cycle ' + filled + ' of ' + total);
    }

    function renderMiniControls(snap) {
      var key = snap.phase + '|' + snap.phaseStatus + '|' + snap.canExtend + '|' + snap.canRedeemDebt + '|' + snap.breakDebtMinutes;
      if (key === lastMiniKey) return;
      lastMiniKey = key;
      el.miniControls.innerHTML = '';

      function addMini(label, cls, onClick) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm ' + cls;
        b.textContent = label;
        b.addEventListener('click', onClick);
        el.miniControls.appendChild(b);
      }

      if (snap.canExtend) {
        addMini('+1m', 'btn-secondary', function () { dispatchAction({ type: 'EXTEND', minutes: 1 }, { fromUser: true }); });
        addMini('+5m', 'btn-secondary', function () { dispatchAction({ type: 'EXTEND', minutes: 5 }, { fromUser: true }); });
      }
      if (snap.phase === 'shortBreak' || snap.phase === 'longBreak') {
        addMini('Skip Break', 'btn-ghost', function () { dispatchAction({ type: 'SKIP_BREAK' }, { fromUser: true }); });
      }
      if (snap.canRedeemDebt) {
        var chunk = Math.min(5, snap.breakDebtMinutes);
        addMini('Redeem +' + chunk + 'm', 'btn-secondary', function () { dispatchAction({ type: 'REDEEM_DEBT' }, { fromUser: true }); });
      }
    }

    function renderControls(snap) {
      var key = snap.phase + '|' + snap.phaseStatus + '|' + snap.alarmActive + '|' + snap.nextPhase + '|' +
        snap.isFlowtimeFocus + '|' + snap.canPause + '|' + snap.strictMode + '|' + (snap.suggestedBreakMinutes || 0);
      if (key === lastControlsKey) return;
      lastControlsKey = key;

      var hadFocusInside = el.controls.contains(document.activeElement);
      var prevAction = hadFocusInside && document.activeElement.getAttribute
        ? document.activeElement.getAttribute('data-action')
        : null;

      var buttons = [];
      if (snap.phaseStatus === 'idle') {
        buttons.push({ label: (PHASE_META[snap.phase] || PHASE_META.focus).startLabel, action: 'START', cls: 'btn btn-primary' });
      } else if (snap.isFlowtimeFocus && (snap.phaseStatus === 'running' || snap.phaseStatus === 'paused')) {
        buttons.push({ label: 'Stop & Break (' + (snap.suggestedBreakMinutes || 1) + 'm)', action: 'STOP_FLOWTIME', cls: 'btn btn-primary' });
        if (snap.phaseStatus === 'running') {
          buttons.push({ label: 'Pause', action: 'PAUSE', cls: 'btn btn-secondary', disabled: !snap.canPause });
        } else {
          buttons.push({ label: 'Resume', action: 'RESUME', cls: 'btn btn-secondary' });
        }
        buttons.push({ label: 'Cancel', action: 'OPEN_CANCEL', cls: 'btn btn-danger' });
      } else if (snap.phaseStatus === 'running') {
        buttons.push({ label: 'Pause', action: 'PAUSE', cls: 'btn btn-primary', disabled: !snap.canPause });
        buttons.push({ label: 'Cancel', action: 'OPEN_CANCEL', cls: 'btn btn-danger' });
      } else if (snap.phaseStatus === 'paused') {
        buttons.push({ label: 'Resume', action: 'RESUME', cls: 'btn btn-primary' });
        buttons.push({ label: 'Cancel', action: 'OPEN_CANCEL', cls: 'btn btn-danger' });
      } else if (snap.phaseStatus === 'awaiting_start') {
        buttons.push({ label: (PHASE_META[snap.nextPhase] || PHASE_META.focus).startLabel, action: 'ADVANCE', cls: 'btn btn-primary' });
        if (snap.alarmActive) {
          buttons.push({ label: 'Dismiss', action: 'DISMISS', cls: 'btn btn-secondary' });
        }
      }

      el.controls.innerHTML = '';
      var focusTarget = null;
      buttons.forEach(function (def, idx) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = def.cls;
        btn.setAttribute('data-action', def.action);
        btn.textContent = def.label;
        if (def.disabled) btn.disabled = true;
        btn.addEventListener('click', function () {
          if (def.action === 'OPEN_CANCEL') {
            Audio.unlock();
            openCancelModal(btn);
          } else {
            dispatchAction({ type: def.action }, { fromUser: true });
          }
        });
        el.controls.appendChild(btn);
        if (!btn.disabled && (def.action === prevAction || (!focusTarget && idx === 0))) {
          focusTarget = btn;
        }
      });

      if (hadFocusInside && focusTarget && typeof focusTarget.focus === 'function') {
        focusTarget.focus();
      }
    }

    function renderTasks(snap) {
      var key = tasksVersion + '|' + (state.activeTaskId || '') + '|' + snap.canSwitchTask + '|' + snap.strictMode + '|' + snap.phase + '|' + snap.phaseStatus;
      if (key === lastTasksKey) return;
      lastTasksKey = key;

      el.taskLockNote.textContent = !snap.canSwitchTask ? 'Locked (Strict Mode)' : '';

      if (data.tasks.length === 0) {
        el.taskList.innerHTML = '<div class="empty-state">No tasks yet. Add one to track estimated vs actual pomodoros.</div>';
        return;
      }

      el.taskList.innerHTML = '';
      data.tasks.forEach(function (t) {
        var taskId = t.id;
        var isActive = state.activeTaskId === taskId;
        var canDel = Engine.canDeleteTask(state, taskId);

        var row = document.createElement('div');
        row.className = 'task-item' + (isActive ? ' is-active' : '') + (t.completed ? ' is-done' : '');

        var check = document.createElement('button');
        check.type = 'button';
        check.className = 'task-check';
        check.setAttribute('aria-pressed', t.completed ? 'true' : 'false');
        check.setAttribute('aria-label', t.completed ? 'Mark task incomplete' : 'Mark task complete');
        check.innerHTML = t.completed ? iconSvg('check') : '';
        check.addEventListener('click', function () {
          var current = findTask(taskId);
          if (!current) return;
          current.completed = !current.completed;
          tasksVersion += 1;
          persist();
          lastTasksKey = '';
          renderTasks(Engine.getSnapshot(state, Date.now()));
        });

        var body = document.createElement('div');
        body.className = 'task-body';
        body.setAttribute('role', 'button');
        body.setAttribute('aria-disabled', snap.canSwitchTask ? 'false' : 'true');
        body.tabIndex = snap.canSwitchTask ? 0 : -1;
        body.innerHTML = '<span class="task-title">' + escapeHtml(t.title) + '</span>' +
          '<span class="task-meta">' +
          (t.tag ? '<span class="task-tag">' + escapeHtml(t.tag) + '</span>' : '') +
          '<span>' + (t.actualPomos || 0) + ' / ' + (t.estPomos || 1) + ' pomos</span>' +
          (isActive ? '<span class="active-badge">Active</span>' : '') +
          '</span>';

        function selectTask() {
          if (!Engine.getSnapshot(state, Date.now()).canSwitchTask) return;
          var nextId = state.activeTaskId === taskId ? null : taskId;
          dispatchAction({ type: 'SET_ACTIVE_TASK', taskId: nextId }, { fromUser: true });
        }
        body.addEventListener('click', selectTask);
        body.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            selectTask();
          }
        });

        var actions = document.createElement('div');
        actions.className = 'task-actions';

        var editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-ghost btn-icon';
        editBtn.setAttribute('aria-label', 'Edit task');
        editBtn.innerHTML = iconSvg('edit');
        editBtn.addEventListener('click', function () {
          var current = findTask(taskId);
          if (!current) return;
          editingTaskId = taskId;
          el.taskForm.elements.title.value = current.title;
          el.taskForm.elements.tag.value = current.tag || '';
          el.taskForm.elements.estPomos.value = String(current.estPomos || 1);
          setFieldState(el.taskForm.elements.title, el.taskTitleErr, el.taskTitleValid, '', false);
          setFieldState(el.taskForm.elements.estPomos, el.taskEstErr, el.taskEstValid, '', false);
          el.taskSubmit.textContent = 'Save Edit';
          el.taskCancelEdit.hidden = false;
          el.taskForm.elements.title.focus();
        });

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-ghost btn-icon';
        delBtn.setAttribute('aria-label', 'Delete task');
        delBtn.innerHTML = iconSvg('close');
        delBtn.disabled = !canDel;
        delBtn.addEventListener('click', function () {
          if (!Engine.canDeleteTask(state, taskId)) return;
          data.tasks = data.tasks.filter(function (x) { return x.id !== taskId; });
          tasksVersion += 1;
          if (state.activeTaskId === taskId) {
            state = Engine.dispatch(state, { type: 'SET_ACTIVE_TASK', taskId: null }, Date.now()).state;
          }
          if (editingTaskId === taskId) resetTaskForm();
          persist();
          lastTasksKey = '';
          lastRenderKey = '';
          render(Date.now());
        });

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        row.appendChild(check);
        row.appendChild(body);
        row.appendChild(actions);
        el.taskList.appendChild(row);
      });
    }

    function setFieldState(inputEl, errEl, validEl, errorMsg, showValid) {
      if (errorMsg) {
        if (inputEl && inputEl.setAttribute) {
          inputEl.setAttribute('aria-invalid', 'true');
          inputEl.setAttribute('data-valid', 'false');
        }
        if (errEl) {
          errEl.textContent = errorMsg;
          errEl.hidden = false;
        }
        if (validEl) validEl.hidden = true;
      } else {
        if (inputEl && inputEl.setAttribute) {
          inputEl.setAttribute('aria-invalid', 'false');
          inputEl.setAttribute('data-valid', showValid ? 'true' : 'false');
        }
        if (errEl) {
          errEl.textContent = '';
          errEl.hidden = true;
        }
        if (validEl) validEl.hidden = !showValid;
      }
    }

    function resetTaskForm() {
      editingTaskId = null;
      el.taskForm.reset();
      if (el.taskForm.elements && el.taskForm.elements.estPomos) {
        el.taskForm.elements.estPomos.value = '1';
      }
      if (el.taskForm.elements) {
        setFieldState(el.taskForm.elements.title, el.taskTitleErr, el.taskTitleValid, '', false);
        setFieldState(el.taskForm.elements.estPomos, el.taskEstErr, el.taskEstValid, '', false);
      }
      el.taskSubmit.textContent = 'Add Task';
      el.taskCancelEdit.hidden = true;
    }

    function renderAmbientControls() {
      el.ambientGrid.innerHTML = '';
      Audio.AMBIENT_KINDS.forEach(function (k) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip' + (data.settings.ambientKind === k.id ? ' is-active' : '');
        btn.setAttribute('aria-pressed', data.settings.ambientKind === k.id ? 'true' : 'false');
        btn.textContent = k.label;
        btn.addEventListener('click', function () {
          Audio.unlock();
          data.settings.ambientKind = k.id;
          persist();
          lastAmbientStateKey = '';
          renderAmbientControls();
          syncAudioAndWakeLock(Engine.getSnapshot(state, Date.now()));
        });
        el.ambientGrid.appendChild(btn);
      });
      var pct = Math.round((data.settings.ambientVolume || 0) * 100);
      el.ambientVol.value = String(pct);
      el.ambientVolVal.textContent = pct + '%';
      el.ambientAutoPause.checked = Boolean(data.settings.autoPauseAmbientOnBreak);
    }

    function renderSettingsControls(snap) {
      el.paletteGrid.innerHTML = '';
      var groups = [
        { key: 'platform', label: 'Platform — Android & Apple' },
        { key: 'classic', label: 'Classic' }
      ];
      groups.forEach(function (g) {
        var items = PALETTES.filter(function (p) { return p.group === g.key; });
        if (!items.length) return;
        var wrap = document.createElement('div');
        var heading = document.createElement('p');
        heading.className = 'palette-group-label';
        heading.textContent = g.label;
        var grid = document.createElement('div');
        grid.className = 'palette-grid';
        items.forEach(function (p) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'palette-btn' + (data.settings.palette === p.id ? ' is-active' : '');
          btn.setAttribute('aria-pressed', data.settings.palette === p.id ? 'true' : 'false');
          var dots = p.dots.map(function (c) {
            return '<span class="swatch-dot" style="background:' + c + '"></span>';
          }).join('');
          btn.innerHTML = '<span>' + escapeHtml(p.label) + '</span><span class="swatch-dots">' + dots + '</span>';
          btn.addEventListener('click', function () {
            data.settings.palette = applyPalette(p.id);
            persist();
            renderSettingsControls(Engine.getSnapshot(state, Date.now()));
          });
          grid.appendChild(btn);
        });
        wrap.appendChild(heading);
        wrap.appendChild(grid);
        el.paletteGrid.appendChild(wrap);
      });

      el.cfgFocus.value = String(data.settings.customDurationsMin.focus);
      el.cfgShort.value = String(data.settings.customDurationsMin.shortBreak);
      el.cfgLong.value = String(data.settings.customDurationsMin.longBreak);
      el.cfgInterval.value = String(data.settings.longBreakInterval);
      el.cfgGoal.value = String(data.settings.goalMinutes);
      el.cfgHydration.value = String(data.settings.hydrationTarget);

      el.cfgStrict.checked = Boolean(snap.strictMode);
      el.cfgStrict.disabled = !snap.canToggleStrict;
      syncFocusBarModeUI();

      if (el.cfgTone.options.length === 0) {
        Audio.CHIME_TONES.forEach(function (t) {
          var opt = document.createElement('option');
          opt.value = t.id;
          opt.textContent = t.label;
          el.cfgTone.appendChild(opt);
        });
      }
      el.cfgTone.value = data.settings.chimeTone;
      var aPct = Math.round((data.settings.alarmVolume || 0) * 100);
      el.cfgAlarmVol.value = String(aPct);
      el.cfgAlarmVolVal.textContent = aPct + '%';
      el.cfgFade.checked = Boolean(data.settings.alarmFadeIn);
      el.cfgRepeat.checked = Boolean(data.settings.alarmRepeat);
      el.cfgVibrate.checked = Boolean(data.settings.vibrate);
      el.cfgWakeLock.checked = Boolean(data.settings.wakeLock);

      var rem = getPromptReminders();
      if (el.remHydration) el.remHydration.checked = Boolean(rem.hydrationEnabled);
      if (el.remEye) el.remEye.checked = Boolean(rem.eyeStrainEnabled);
      if (el.remBreak) el.remBreak.checked = Boolean(rem.breakExerciseEnabled);
      if (el.remTask) el.remTask.checked = Boolean(rem.taskNudgeEnabled);
      if (el.remAmbient) el.remAmbient.checked = Boolean(rem.ambientNudgeEnabled);
      if (el.remHydrationMin) el.remHydrationMin.value = String(rem.hydrationIntervalMin || 15);
      if (el.remEyeMin) el.remEyeMin.value = String(rem.eyeStrainIntervalMin || 20);
      if (el.remSnoozeMin) el.remSnoozeMin.value = String(rem.snoozeMin || 5);

      updateNotifStatus();
    }

    function updateNotifStatus() {
      var caps = Audio.capabilities();
      var txt = '';
      if (caps.fileProtocol) {
        txt = 'Unavailable on file:// (HTTPS required)';
        el.enableNotifBtn.disabled = true;
      } else if (!caps.notifications) {
        txt = 'Not supported in this browser';
        el.enableNotifBtn.disabled = true;
      } else if (typeof Notification !== 'undefined') {
        txt = 'Permission: ' + Notification.permission;
        el.enableNotifBtn.disabled = Notification.permission === 'granted';
        el.enableNotifBtn.textContent = Notification.permission === 'granted' ? 'Enabled' : 'Enable';
      }
      if (txt !== lastNotifStatus) {
        lastNotifStatus = txt;
        el.notifStatus.textContent = txt;
      }
    }

    function renderStats(dayKey) {
      var hLogs = Array.isArray(data.hydrationLogs) ? data.hydrationLogs : [];
      var wLogs = Array.isArray(data.wellnessLogs) ? data.wellnessLogs : [];
      var key = dayKey + '|' + data.sessionLogs.length + '|' + data.interruptionLogs.length + '|' +
        data.settings.goalMinutes + '|' + (data.hydration.cups || 0) + '|' + data.settings.hydrationTarget + '|' +
        hLogs.length + '|' + wLogs.length;
      if (key === lastStatsKey) return;
      lastStatsKey = key;

      var s = Analytics.computeSummary(
        data.sessionLogs,
        data.interruptionLogs,
        data.settings.goalMinutes,
        dayKey,
        hLogs,
        wLogs
      );

      if (el.wellnessKpi && s.wellness) {
        el.wellnessKpi.innerHTML = [
          { v: (data.hydration.cups || 0) + '/' + (data.settings.hydrationTarget || 8), l: 'Water Cups' },
          { v: String(s.wellness.todayHydrationYes), l: 'Yes Logged' },
          { v: String(s.wellness.todayEyeRests), l: 'Eye Rests' },
          { v: String(s.wellness.todayStretches), l: 'Stretches' }
        ].map(function (k) {
          return '<div class="kpi"><span class="kpi-val">' + k.v + '</span><span class="kpi-lbl">' + k.l + '</span></div>';
        }).join('');
      }
      if (el.wellnessLog && s.wellness) {
        var combined = [];
        s.wellness.recentHydrationLogs.forEach(function (entry) {
          var lbl = entry.response === 'yes' ? 'Drank water (+1)' : (entry.response === 'snooze' ? 'Water snoozed' : 'Water skipped');
          combined.push({ atMs: entry.atMs || 0, label: lbl, meta: formatShortTime(entry.atMs) + ' · ' + (entry.cupsAfter || 0) + ' cups' });
        });
        s.wellness.recentWellnessLogs.forEach(function (entry) {
          var kLbl = entry.kind === 'eye_rest' ? '20-20-20 eye rest' : (entry.kind === 'stretch' ? (entry.detail || 'Stretch') : 'Breathing');
          combined.push({ atMs: entry.atMs || 0, label: kLbl, meta: formatShortTime(entry.atMs) + ' · ' + (entry.response || 'done') });
        });
        combined.sort(function (a, b) { return b.atMs - a.atMs; });
        if (combined.length === 0) {
          el.wellnessLog.innerHTML = '<div class="empty-state">No hydration or wellness gestures logged yet today.</div>';
        } else {
          el.wellnessLog.innerHTML = combined.slice(0, 6).map(function (row) {
            return '<div class="log-row"><span>' + escapeHtml(row.label) + '</span><span class="muted">' + escapeHtml(row.meta) + '</span></div>';
          }).join('');
        }
      }
      syncLauncherBadges();

      el.stripPomos.textContent = String(s.todayPomodoros);
      el.stripMins.textContent = s.todayFocusMinutes + 'm';
      el.stripGoal.textContent = s.goalPct + '%';
      el.stripStreak.textContent = s.currentStreak + 'd';

      el.goalText.textContent = s.todayFocusMinutes + 'm / ' + s.goalMinutes + 'm goal';
      el.goalPct.textContent = s.goalPct + '%' + (s.goalMet ? ' ✓' : '');
      el.goalFill.style.width = s.goalPct + '%';

      el.kpiGrid.innerHTML = [
        { v: s.todayFocusMinutes + 'm', l: 'Focus Today' },
        { v: s.todayBreakMinutes + 'm', l: 'Break Today' },
        { v: s.currentStreak + 'd', l: 'Current Streak' },
        { v: s.bestStreak + 'd', l: 'Best Streak' }
      ].map(function (k) {
        return '<div class="kpi"><span class="kpi-val">' + k.v + '</span><span class="kpi-lbl">' + k.l + '</span></div>';
      }).join('');

      el.weeklyChart.innerHTML = s.weekly.map(function (w) {
        var hPct = s.weeklyMaxSec > 0 ? Math.round((w.focusSeconds / s.weeklyMaxSec) * 100) : 0;
        return '<div class="bar-col' + (w.isToday ? ' is-today' : '') + '" title="' + w.dayKey + ': ' + w.focusMinutes + 'm">' +
          '<div class="bar-track"><div class="bar-fill" style="height:' + hPct + '%"></div></div>' +
          '<span class="bar-lbl">' + w.label + '</span>' +
          '</div>';
      }).join('');

      el.heatmap.innerHTML = s.heatmap.map(function (c) {
        return '<div class="heat-cell' + (c.isToday ? ' is-today' : '') + '" data-level="' + c.level + '" title="' + c.dayKey + ': ' + c.focusMinutes + 'm (' + c.pomodoros + ' pomos)"></div>';
      }).join('');

      if (s.tags.length === 0) {
        el.tagList.innerHTML = '<div class="empty-state">Complete focus sessions to see tag breakdown.</div>';
      } else {
        el.tagList.innerHTML = s.tags.map(function (t) {
          return '<div class="tag-row"><span>' + escapeHtml(t.tag) + '</span>' +
            '<div class="tag-bar"><div class="tag-bar-fill" style="width:' + t.sharePct + '%"></div></div>' +
            '<span class="tag-value">' + t.minutes + 'm</span></div>';
        }).join('');
      }

      if (s.recentSessions.length === 0) {
        el.sessionLog.innerHTML = '<div class="empty-state">No sessions logged yet.</div>';
      } else {
        el.sessionLog.innerHTML = s.recentSessions.slice(0, 8).map(function (entry) {
          var sec = typeof entry.actualSeconds === 'number' && isFinite(entry.actualSeconds) ? Math.max(0, entry.actualSeconds) : 0;
          var mins = Math.round(sec / 60);
          var title = entry.taskTitle || (PHASE_META[entry.phase] ? PHASE_META[entry.phase].label : entry.phase);
          return '<div class="log-row' + (entry.status === 'cancelled' ? ' is-cancelled' : '') + '">' +
            '<span>' + escapeHtml(title) + (entry.taskTag ? ' <span class="muted">· ' + escapeHtml(entry.taskTag) + '</span>' : '') + '</span>' +
            '<span class="muted">' + mins + 'm · ' + escapeHtml(entry.status || 'done') + '</span>' +
            '</div>';
        }).join('');
      }

      if (s.recentInterruptions.length === 0) {
        el.interruptionLog.innerHTML = '<div class="empty-state">Zero interruptions logged.</div>';
      } else {
        el.interruptionLog.innerHTML = s.recentInterruptions.slice(0, 6).map(function (intr) {
          return '<div class="log-row"><span>' + escapeHtml(intr.reason || intr.kind || 'Paused') + '</span>' +
            '<span class="muted">' + escapeHtml(intr.kind || 'pause') + ' · ' + escapeHtml(intr.dayKey || '') + '</span></div>';
        }).join('');
      }
    }

    function render(nowMs) {
      var now = typeof nowMs === 'number' ? nowMs : Date.now();
      var snap = Engine.getSnapshot(state, now);
      var meta = PHASE_META[snap.phase] || PHASE_META.focus;
      var dayKey = Engine.formatDayKey(now);

      var offset = snap.isFlowtimeFocus
        ? (RING_CIRCUMFERENCE * (1 - ((snap.elapsedSeconds % 60) / 60))).toFixed(2)
        : (RING_CIRCUMFERENCE * (1 - snap.progress)).toFixed(2);

      var activeTask = findTask(state.activeTaskId);
      var activeTaskTitle = activeTask ? activeTask.title : '';
      var renderKey = snap.phase + '|' + snap.phaseStatus + '|' + snap.alarmActive + '|' +
        snap.remainingSeconds + '|' + snap.elapsedSeconds + '|' + snap.overtimeSeconds + '|' +
        offset + '|' + snap.completedFocusInCycle + '|' + snap.longBreakInterval + '|' +
        snap.presetId + '|' + (snap.pendingPresetId || '') + '|' + snap.breakDebtMinutes + '|' +
        snap.strictMode + '|' + (state.activeTaskId || '') + '|' + activeTaskTitle + '|' +
        (snap.suggestedBreakMinutes || 0);

      if (renderKey !== lastRenderKey) {
        lastRenderKey = renderKey;
        el.shell.setAttribute('data-phase', snap.phase);
        el.shell.setAttribute('data-status', snap.phaseStatus);
        el.shell.setAttribute('data-alarm', snap.alarmActive ? 'true' : 'false');

        el.strictBadge.hidden = !snap.strictMode;
        el.debtBadge.hidden = !(snap.breakDebtMinutes > 0);
        el.debtBadge.textContent = 'Debt ' + snap.breakDebtMinutes + 'm';
        el.pendingBadge.hidden = !snap.pendingPresetId;
        if (snap.pendingPresetId) el.pendingBadge.textContent = 'Next: ' + snap.pendingPresetId;

        el.progressCircle.setAttribute('stroke-dashoffset', offset);

        var clockText;
        if (snap.isFlowtimeFocus) {
          clockText = formatMMSS(snap.elapsedSeconds);
          el.phasePill.textContent = 'Flowtime';
          el.subStatus.textContent = snap.phaseStatus === 'paused'
            ? 'Paused · ' + (snap.suggestedBreakMinutes || 1) + 'm brk'
            : 'Count-up · ' + (snap.suggestedBreakMinutes || 1) + 'm brk';
          Audio.updateTitle(snap.phaseStatus === 'idle' ? 'Pomodo It' : clockText + ' · Flowtime — Pomodo It');
        } else if (snap.phaseStatus === 'awaiting_start') {
          clockText = '+' + formatMMSS(snap.overtimeSeconds);
          el.phasePill.textContent = meta.doneLabel;
          el.subStatus.textContent = snap.alarmActive ? 'Alert active' : 'Silenced · overtime';
          Audio.updateTitle(clockText + ' · ' + meta.doneLabel + ' — Pomodo It');
        } else {
          clockText = formatMMSS(snap.remainingSeconds);
          el.phasePill.textContent = meta.label;
          el.subStatus.textContent = snap.phaseStatus === 'paused'
            ? 'Paused'
            : snap.phaseStatus === 'running'
              ? 'Manual start'
              : 'Ready';
          Audio.updateTitle(snap.phaseStatus === 'idle' ? 'Pomodo It' : clockText + ' · ' + meta.label + ' — Pomodo It');
        }

        el.clock.textContent = clockText;
        el.clock.classList.toggle('is-long', clockText.length >= 6);
        if (barMinimized) syncRingRestoreA11y(true);

        el.activeTaskName.textContent = activeTaskTitle || 'No task selected';

        el.resetCycleBtn.disabled = !snap.canResetCycle;
        el.cfgStrict.disabled = !snap.canToggleStrict;
        el.cfgStrict.checked = Boolean(snap.strictMode);

        renderCycleDots(snap.completedFocusInCycle, snap.longBreakInterval);
        renderPresets(snap);
        renderMiniControls(snap);
        renderControls(snap);
        renderTasks(snap);
        guidedHandle.setBreakActive(snap.phase === 'shortBreak' || snap.phase === 'longBreak', breakCounter);
        updatePanelOffset();
      }

      renderStats(dayKey);
      return snap;
    }

    // --- Event Bindings ---
    if (el.ringStage) {
      el.ringStage.addEventListener('click', function () {
        if (suppressNextRingClick) {
          suppressNextRingClick = false;
          clearSuppressClickTimer();
          return;
        }
        scrollToTopIfMinimized();
      });
      el.ringStage.addEventListener('keydown', function (ev) {
        if (barMinimized && (ev.key === 'Enter' || ev.key === ' ')) {
          ev.preventDefault();
          scrollToTopIfMinimized();
        }
      });
    }

    if (el.topPanel) {
      el.topPanel.addEventListener('pointerdown', onDockPointerDown);
      el.topPanel.addEventListener('pointermove', onDockPointerMove);
      el.topPanel.addEventListener('pointerup', onDockPointerEnd);
      el.topPanel.addEventListener('pointercancel', onDockPointerEnd);
    }

    if (el.dismissNoticeBtn && el.fileNotice) {
      el.dismissNoticeBtn.addEventListener('click', function () {
        el.fileNotice.hidden = true;
      });
    }

    function validateTaskTitle(showValid) {
      var input = el.taskForm.elements && el.taskForm.elements.title;
      var val = input ? String(input.value || '').trim() : '';
      var err = val ? '' : 'Enter a task title, e.g. Draft sprint notes.';
      setFieldState(input, el.taskTitleErr, el.taskTitleValid, err, Boolean(showValid && val));
      return !err;
    }

    function validateTaskEst(showValid) {
      var input = el.taskForm.elements && el.taskForm.elements.estPomos;
      var raw = input ? String(input.value || '').trim() : '';
      var parsed = Number(raw);
      var ok = raw !== '' && isFinite(parsed) && Math.floor(parsed) === parsed && parsed >= 1 && parsed <= 99;
      var err = ok ? '' : 'Enter a whole number from 1 to 99.';
      setFieldState(input, el.taskEstErr, el.taskEstValid, err, Boolean(showValid && ok));
      return ok;
    }

    if (el.taskForm.elements && el.taskForm.elements.title && el.taskForm.elements.title.addEventListener) {
      el.taskForm.elements.title.addEventListener('blur', function () {
        if (String(el.taskForm.elements.title.value || '').length > 0) validateTaskTitle(true);
      });
      el.taskForm.elements.title.addEventListener('input', function () {
        var inp = el.taskForm.elements.title;
        if (inp.getAttribute && inp.getAttribute('aria-invalid') === 'true') validateTaskTitle(true);
      });
    }
    if (el.taskForm.elements && el.taskForm.elements.estPomos && el.taskForm.elements.estPomos.addEventListener) {
      el.taskForm.elements.estPomos.addEventListener('blur', function () { validateTaskEst(true); });
      el.taskForm.elements.estPomos.addEventListener('input', function () {
        var inp = el.taskForm.elements.estPomos;
        if (inp.getAttribute && inp.getAttribute('aria-invalid') === 'true') validateTaskEst(true);
      });
    }

    el.taskForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var titleOk = validateTaskTitle(true);
      var estOk = validateTaskEst(true);
      if (!titleOk) {
        if (el.taskForm.elements.title && el.taskForm.elements.title.focus) el.taskForm.elements.title.focus();
        return;
      }
      if (!estOk) {
        if (el.taskForm.elements.estPomos && el.taskForm.elements.estPomos.focus) el.taskForm.elements.estPomos.focus();
        return;
      }
      var title = el.taskForm.elements.title.value.trim();
      var tag = el.taskForm.elements.tag.value.trim();
      var est = Math.max(1, Math.min(99, parseInt(el.taskForm.elements.estPomos.value, 10) || 1));

      if (editingTaskId) {
        var existing = findTask(editingTaskId);
        if (existing) {
          existing.title = title;
          existing.tag = tag;
          existing.estPomos = est;
          tasksVersion += 1;
        }
      } else {
        var newTask = {
          id: makeId(),
          title: title,
          tag: tag,
          estPomos: est,
          actualPomos: 0,
          completed: false,
          createdAtMs: Date.now()
        };
        data.tasks.unshift(newTask);
        tasksVersion += 1;
        if (!state.activeTaskId) {
          var setRes = Engine.dispatch(state, { type: 'SET_ACTIVE_TASK', taskId: newTask.id }, Date.now());
          state = setRes.state;
        }
      }
      resetTaskForm();
      persist();
      lastTasksKey = '';
      lastRenderKey = '';
      render(Date.now());
    });

    el.taskCancelEdit.addEventListener('click', resetTaskForm);

    el.ambientVol.addEventListener('input', function () {
      Audio.unlock();
      var v = Math.max(0, Math.min(1, Number(el.ambientVol.value) / 100));
      data.settings.ambientVolume = v;
      el.ambientVolVal.textContent = Math.round(v * 100) + '%';
      lastAmbientStateKey = '';
      persist();
      syncAudioAndWakeLock(Engine.getSnapshot(state, Date.now()));
    });

    el.ambientAutoPause.addEventListener('change', function () {
      data.settings.autoPauseAmbientOnBreak = el.ambientAutoPause.checked;
      lastAmbientStateKey = '';
      persist();
      syncAudioAndWakeLock(Engine.getSnapshot(state, Date.now()));
    });

    el.resetCycleBtn.addEventListener('click', function () {
      dispatchAction({ type: 'RESET_CYCLE' }, { fromUser: true });
    });

    el.cfgGoal.addEventListener('change', function () {
      var goal = Math.max(5, Math.min(1440, parseInt(el.cfgGoal.value, 10) || 120));
      el.cfgGoal.value = String(goal);
      data.settings.goalMinutes = goal;
      persist();
      lastStatsKey = '';
      render(Date.now());
    });

    el.cfgHydration.addEventListener('change', function () {
      var cups = Math.max(1, Math.min(32, parseInt(el.cfgHydration.value, 10) || 8));
      el.cfgHydration.value = String(cups);
      data.settings.hydrationTarget = cups;
      persist();
      guidedHandle.syncHydration();
      syncLauncherBadges();
      lastStatsKey = '';
      renderStats(Engine.formatDayKey(Date.now()));
    });

    function saveReminderChanges() {
      if (!data.settings.reminders) {
        data.settings.reminders = Prompt ? Prompt.createDefaultReminderSettings() : {};
      }
      var r = data.settings.reminders;
      if (el.remHydration) r.hydrationEnabled = Boolean(el.remHydration.checked);
      if (el.remEye) r.eyeStrainEnabled = Boolean(el.remEye.checked);
      if (el.remBreak) r.breakExerciseEnabled = Boolean(el.remBreak.checked);
      if (el.remTask) r.taskNudgeEnabled = Boolean(el.remTask.checked);
      if (el.remAmbient) r.ambientNudgeEnabled = Boolean(el.remAmbient.checked);
      if (el.remHydrationMin) {
        var hv = Math.max(5, Math.min(120, parseInt(el.remHydrationMin.value, 10) || 15));
        el.remHydrationMin.value = String(hv);
        r.hydrationIntervalMin = hv;
      }
      if (el.remEyeMin) {
        var ev = Math.max(5, Math.min(120, parseInt(el.remEyeMin.value, 10) || 20));
        el.remEyeMin.value = String(ev);
        r.eyeStrainIntervalMin = ev;
      }
      if (el.remSnoozeMin) {
        var sv = Math.max(1, Math.min(30, parseInt(el.remSnoozeMin.value, 10) || 5));
        el.remSnoozeMin.value = String(sv);
        r.snoozeMin = sv;
      }
      persist();
    }

    [el.remHydration, el.remEye, el.remBreak, el.remTask, el.remAmbient, el.remHydrationMin, el.remEyeMin, el.remSnoozeMin].forEach(function (inp) {
      if (inp && inp.addEventListener) inp.addEventListener('change', saveReminderChanges);
    });
    if (el.previewHydrationBtn) el.previewHydrationBtn.addEventListener('click', function () { triggerPreviewPrompt('hydration'); });
    if (el.previewEyeBtn) el.previewEyeBtn.addEventListener('click', function () { triggerPreviewPrompt('eyeStrain'); });
    if (el.previewBreakBtn) el.previewBreakBtn.addEventListener('click', function () { triggerPreviewPrompt('breakExercise'); });

    if (el.navButtons && el.navButtons.length) {
      for (var nb = 0; nb < el.navButtons.length; nb++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            navigateTo(btn.getAttribute('data-nav-page'), true);
          });
        })(el.navButtons[nb]);
      }
    }
    if (el.jumpTasksBtn) el.jumpTasksBtn.addEventListener('click', function () { navigateTo('tasks', true); });
    if (el.openAmbientBtn) el.openAmbientBtn.addEventListener('click', function () { openDrawerSheet('ambient', el.openAmbientBtn); });
    if (el.openWellnessBtn) el.openWellnessBtn.addEventListener('click', function () { openDrawerSheet('wellness', el.openWellnessBtn); });
    if (el.statsOpenWellnessBtn) el.statsOpenWellnessBtn.addEventListener('click', function () { openDrawerSheet('wellness', el.statsOpenWellnessBtn); });
    if (el.quickWaterBtn) {
      el.quickWaterBtn.addEventListener('click', function () {
        var now = Date.now();
        data.hydration.cups = (data.hydration.cups || 0) + 1;
        appendHydrationLog('yes', 'manual', data.hydration.cups, now);
        persist();
        guidedHandle.syncHydration();
        syncLauncherBadges();
        lastStatsKey = '';
        renderStats(Engine.formatDayKey(now));
        announce('Hydration logged: ' + data.hydration.cups + ' of ' + (data.settings.hydrationTarget || 8) + ' cups.');
      });
    }
    if (el.closeSheetBtns && el.closeSheetBtns.length) {
      for (var cs = 0; cs < el.closeSheetBtns.length; cs++) {
        el.closeSheetBtns[cs].addEventListener('click', closeDrawerSheet);
      }
    }
    if (el.ambientSheet) {
      el.ambientSheet.addEventListener('click', function (ev) {
        if (ev.target === el.ambientSheet) closeDrawerSheet();
      });
    }
    if (el.wellnessSheet) {
      el.wellnessSheet.addEventListener('click', function (ev) {
        if (ev.target === el.wellnessSheet) closeDrawerSheet();
      });
    }

    if (el.promptAccept) el.promptAccept.addEventListener('click', function () { handlePromptAction('accept'); });
    if (el.promptDemoToggle) {
      el.promptDemoToggle.addEventListener('click', function () {
        if (!promptState || !promptState.activePrompt) return;
        promptDemoOpen = !promptDemoOpen;
        syncPromptDemo(promptState.activePrompt);
      });
    }
    if (el.promptSecondary) el.promptSecondary.addEventListener('click', function () { handlePromptAction('secondary'); });
    if (el.promptNext) el.promptNext.addEventListener('click', function () { handlePromptAction('next'); });
    if (el.promptSnooze) el.promptSnooze.addEventListener('click', function () { handlePromptAction('snooze'); });
    if (el.promptSkip) el.promptSkip.addEventListener('click', function () { handlePromptAction('skip'); });
    if (el.promptEyeStart) el.promptEyeStart.addEventListener('click', startPromptEyeTimer);

    function onHashChange() {
      navigateTo(parseHash(typeof window !== 'undefined' && window.location ? window.location.hash : ''), false);
    }

    function readIntInRange(inputEl, min, max, label) {
      var raw = inputEl ? String(inputEl.value || '').trim() : '';
      var n = Number(raw);
      if (raw === '' || !isFinite(n) || Math.floor(n) !== n || n < min || n > max) {
        return { ok: false, error: label + ' must be a whole number from ' + min + ' to ' + max + '.' };
      }
      return { ok: true, value: n };
    }

    function clearCustomError() {
      [el.cfgFocus, el.cfgShort, el.cfgLong, el.cfgInterval, el.cfgGoal, el.cfgHydration].forEach(function (inp) {
        if (inp && inp.setAttribute) inp.setAttribute('aria-invalid', 'false');
      });
      if (el.cfgError) {
        el.cfgError.textContent = '';
        el.cfgError.hidden = true;
      }
    }

    [el.cfgFocus, el.cfgShort, el.cfgLong, el.cfgInterval, el.cfgGoal, el.cfgHydration].forEach(function (inp) {
      if (inp && inp.addEventListener) {
        inp.addEventListener('input', function () {
          if (el.cfgError && !el.cfgError.hidden) clearCustomError();
        });
      }
    });

    el.applyCustomBtn.addEventListener('click', function () {
      var checks = [
        { el: el.cfgFocus, res: readIntInRange(el.cfgFocus, 1, 180, 'Focus') },
        { el: el.cfgShort, res: readIntInRange(el.cfgShort, 1, 60, 'Short break') },
        { el: el.cfgLong, res: readIntInRange(el.cfgLong, 1, 120, 'Long break') },
        { el: el.cfgInterval, res: readIntInRange(el.cfgInterval, 1, 24, 'Long break interval') },
        { el: el.cfgGoal, res: readIntInRange(el.cfgGoal, 5, 1440, 'Daily goal') },
        { el: el.cfgHydration, res: readIntInRange(el.cfgHydration, 1, 32, 'Water cups') }
      ];
      clearCustomError();
      for (var i = 0; i < checks.length; i++) {
        if (!checks[i].res.ok) {
          if (checks[i].el && checks[i].el.setAttribute) checks[i].el.setAttribute('aria-invalid', 'true');
          if (el.cfgError) {
            el.cfgError.textContent = checks[i].res.error;
            el.cfgError.hidden = false;
          }
          if (checks[i].el && checks[i].el.focus) checks[i].el.focus();
          return;
        }
      }
      var f = checks[0].res.value;
      var sh = checks[1].res.value;
      var lg = checks[2].res.value;
      var iv = checks[3].res.value;
      var goal = checks[4].res.value;
      var cups = checks[5].res.value;

      data.settings.customDurationsMin = { focus: f, shortBreak: sh, longBreak: lg };
      data.settings.longBreakInterval = iv;
      data.settings.goalMinutes = goal;
      data.settings.hydrationTarget = cups;
      data.settings.presetId = 'custom';
      persist();
      guidedHandle.syncHydration();
      lastStatsKey = '';
      dispatchAction({
        type: 'SET_PRESET',
        presetId: 'custom',
        durationsMin: data.settings.customDurationsMin,
        longBreakInterval: iv
      }, { fromUser: true });
    });

    el.cfgStrict.addEventListener('change', function () {
      dispatchAction({ type: 'SET_STRICT_MODE', enabled: el.cfgStrict.checked }, { fromUser: true });
      el.cfgStrict.checked = Boolean(state.strictMode);
    });

    el.cfgTone.addEventListener('change', function () {
      data.settings.chimeTone = el.cfgTone.value;
      persist();
    });

    el.previewToneBtn.addEventListener('click', function () {
      Audio.unlock();
      Audio.previewTone(data.settings.chimeTone, data.settings.alarmVolume, data.settings.alarmFadeIn);
    });

    el.cfgAlarmVol.addEventListener('input', function () {
      var v = Math.max(0, Math.min(1, Number(el.cfgAlarmVol.value) / 100));
      data.settings.alarmVolume = v;
      el.cfgAlarmVolVal.textContent = Math.round(v * 100) + '%';
      persist();
    });

    el.cfgFade.addEventListener('change', function () { data.settings.alarmFadeIn = el.cfgFade.checked; persist(); });
    el.cfgRepeat.addEventListener('change', function () { data.settings.alarmRepeat = el.cfgRepeat.checked; persist(); });
    el.cfgVibrate.addEventListener('change', function () { data.settings.vibrate = el.cfgVibrate.checked; persist(); });
    el.cfgWakeLock.addEventListener('change', function () {
      data.settings.wakeLock = el.cfgWakeLock.checked;
      persist();
      syncAudioAndWakeLock(Engine.getSnapshot(state, Date.now()));
    });

    el.enableNotifBtn.addEventListener('click', function () {
      Audio.unlock();
      Audio.requestNotificationPermission().then(function () {
        updateNotifStatus();
      });
    });

    el.confirmCancelBtn.addEventListener('click', function () {
      var note = el.reasonNote.value.trim();
      var reason = note ? selectedCancelReason + ': ' + note : selectedCancelReason;
      closeCancelModal();
      dispatchAction({ type: 'CANCEL', reason: reason }, { fromUser: true });
    });
    el.closeCancelBtn.addEventListener('click', closeCancelModal);
    el.cancelModal.addEventListener('click', function (ev) {
      if (ev.target === el.cancelModal) closeCancelModal();
    });

    function onDocumentKeydown(ev) {
      if (cancelModalOpen) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeCancelModal();
        } else if (ev.key === 'Tab') {
          trapModalFocus(el.cancelModal, ev);
        }
      } else if (openSheet) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeDrawerSheet();
        } else if (ev.key === 'Tab') {
          var activeDialog = openSheet === 'ambient' ? el.ambientSheet : el.wellnessSheet;
          trapModalFocus(activeDialog, ev);
        }
      }
    }
    document.addEventListener('keydown', onDocumentKeydown);

    // Rehydrate from StoreRepository before dispatching SW notification actions (Strict Mode safe!).
    function applySwAction(action) {
      if (action === 'advance') {
        dispatchAction({ type: 'ADVANCE' });
      } else if (action === 'dismiss') {
        dispatchAction({ type: 'DISMISS' });
      } else if (action === 'extend5') {
        dispatchAction({ type: 'EXTEND', minutes: 5 });
      }
    }

    function onServiceWorkerMessage(ev) {
      var msg = ev && ev.data;
      if (!msg || msg.type !== 'POMODO_SW_ACTION') return;
      var fresh = Store.load();
      data = fresh;
      state = Engine.sanitizeState(fresh.timer);
      if (fresh.activeTaskId && !state.activeTaskId) {
        state = Engine.dispatch(state, { type: 'SET_ACTIVE_TASK', taskId: fresh.activeTaskId }, Date.now()).state;
      }
      data.settings.palette = applyPalette(data.settings.palette);
      if (Prompt && typeof Prompt.hydrateState === 'function') {
        promptState = Prompt.hydrateState(fresh.promptState, Engine.formatDayKey(Date.now()));
      }
      tasksVersion += 1;
      lastDayKey = (fresh.hydration && fresh.hydration.dayKey) ? fresh.hydration.dayKey : '';
      lastRenderKey = '';
      lastTasksKey = '';
      lastStatsKey = '';
      lastAmbientStateKey = '';
      renderAmbientControls();
      renderSettingsControls(Engine.getSnapshot(state, Date.now()));
      syncFocusBarModeUI();
      syncLauncherBadges();
      guidedHandle.syncHydration();
      applySwAction(msg.action);
    }

    if (typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
      navigator.serviceWorker.addEventListener('message', onServiceWorkerMessage);
    }

    // Read cold-start SW notification action query parameter early; apply after initial render/hydration.
    var pendingSwAction = null;
    try {
      if (typeof window !== 'undefined' && window.location && window.location.search && typeof URLSearchParams === 'function') {
        var params = new URLSearchParams(window.location.search);
        pendingSwAction = params.get('sw_action');
        if (pendingSwAction) {
          params.delete('sw_action');
          var cleanSearch = params.toString();
          var cleanUrl = window.location.pathname + (cleanSearch ? '?' + cleanSearch : '') + window.location.hash;
          if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', cleanUrl);
          }
        }
      }
    } catch (_err) {}

    function onVisibilityOrFocus() {
      if (document.visibilityState === 'visible') {
        Audio.unlock();
        var snap = Engine.getSnapshot(state, Date.now());
        Audio.reacquireWakeLockIfActive(snap.phaseStatus === 'running');
      }
      if (promptEyeStartedAtMs !== null) {
        renderPromptEyeTimer(Date.now());
      }
      dispatchAction({ type: 'TICK' });
    }

    function onFirstGesture() {
      Audio.unlock();
      window.removeEventListener('pointerdown', onFirstGesture);
    }

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('pageshow', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('resize', updatePanelOffset);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointerdown', onFirstGesture);
    window.addEventListener('hashchange', onHashChange);

    if (el.toggleMinimizeBtn) {
      el.toggleMinimizeBtn.addEventListener('click', function () {
        var nextMode = getFocusBarMode() === 'auto' ? 'sticky' : 'auto';
        applyFocusBarMode(nextMode, true);
      });
    }

    if (el.cfgMinimize) {
      el.cfgMinimize.addEventListener('change', function () {
        applyFocusBarMode(el.cfgMinimize.checked ? 'auto' : 'sticky', true);
      });
    }

    if (typeof ResizeObserver === 'function' && el.topPanel) {
      try {
        heroResizeObserver = new ResizeObserver(function () {
          if (!barMinimized) measureHeroHeight();
        });
        heroResizeObserver.observe(el.topPanel);
      } catch (_err) {
        heroResizeObserver = null;
      }
    }

    registerServiceWorker(Audio);
    if (didMutateOnBoot) persist();
    renderAmbientControls();
    renderSettingsControls(Engine.getSnapshot(state, bootNow));
    syncFocusBarModeUI();
    var initialScrollY = readScrollY();
    var initialSnap = render(bootNow);
    measureHeroHeight();
    navigateTo(currentPage, false);
    setFocusBarMode(getFocusBarMode() === 'auto' && initialScrollY >= SCROLL_MINIMIZE_Y, false);
    updatePanelOffset();
    syncAudioAndWakeLock(initialSnap);
    syncLauncherBadges();
    if (pendingSwAction) {
      applySwAction(pendingSwAction);
    } else {
      evaluatePrompts(initialSnap, bootNow);
      if (pendingBootEvents.length > 0) {
        handleEvents(pendingBootEvents, state);
        var postBootMsg = describeTransition(preBootPhase, preBootStatus, preBootAlarm, initialSnap);
        if (postBootMsg) announce(postBootMsg);
        lastStatusKey = initialSnap.phase + '|' + initialSnap.phaseStatus + '|' + initialSnap.alarmActive;
      }
    }

    var intervalId = window.setInterval(function () {
      dispatchAction({ type: 'TICK' });
    }, 250);

    return function unmount() {
      resetDockPosition();
      clearBarFlip();
      cancelScrollRaf();
      if (el.topPanel) {
        el.topPanel.removeEventListener('pointerdown', onDockPointerDown);
        el.topPanel.removeEventListener('pointermove', onDockPointerMove);
        el.topPanel.removeEventListener('pointerup', onDockPointerEnd);
        el.topPanel.removeEventListener('pointercancel', onDockPointerEnd);
      }
      if (heroResizeObserver && typeof heroResizeObserver.disconnect === 'function') {
        heroResizeObserver.disconnect();
        heroResizeObserver = null;
      }
      window.clearInterval(intervalId);
      stopPromptEyeTimer();
      guidedHandle.destroy();
      Audio.destroy();
      document.removeEventListener('keydown', onDocumentKeydown);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('pageshow', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('resize', updatePanelOffset);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('hashchange', onHashChange);
      if (typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.removeEventListener) {
        navigator.serviceWorker.removeEventListener('message', onServiceWorkerMessage);
      }
    };
  }

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.UIController = { mount: mount, PALETTES: PALETTES, computeEdgeSnap: computeEdgeSnap };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.PomodoIt.UIController;
  }
})(typeof window !== 'undefined' ? window : globalThis);
