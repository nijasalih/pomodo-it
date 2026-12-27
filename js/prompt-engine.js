/* Pomodo It — PromptEngine
 * Pure, DOM-free contextual reminder state machine & hash router helper.
 * Drives non-blocking pop-ups: hydration during focus, 20-20-20 eye-strain/blink
 * tips, stretch/posture exercise prompts on break, subtle task/ambient nudges,
 * and daily goal celebration.
 * Classic ordered IIFE attached to window.PomodoIt.PromptEngine.
 */
(function (root) {
  'use strict';

  var COOLDOWN_MS = 45 * 1000;
  var VALID_PAGES = { focus: true, tasks: true, stats: true, settings: true };
  var LEGACY_HASH_MAP = {
    'sec-focus': 'focus',
    'sec-tasks': 'tasks',
    'sec-stats': 'stats',
    'sec-settings': 'settings',
    'sec-break': 'focus'
  };

  var DEFAULT_STRETCHES = [
    {
      id: 'neck-roll',
      sprite: './icons/exercises/neck-roll.jpg',
      title: 'Neck Roll',
      instruction: 'Drop your chin gently toward your chest and roll ear-to-ear slowly.',
      duration: '30s'
    },
    {
      id: 'shoulder-shrugs',
      sprite: './icons/exercises/shoulder-shrugs.jpg',
      title: 'Shoulder Shrugs',
      instruction: 'Lift both shoulders to your ears, hold briefly, then drop and exhale.',
      duration: '20s'
    },
    {
      id: 'wrist-stretch',
      sprite: './icons/exercises/wrist-stretch.jpg',
      title: 'Wrist Extensor Stretch',
      instruction: 'Extend one arm straight with palm up and gently pull fingers back.',
      duration: '30s'
    },
    {
      id: 'spinal-twist',
      sprite: './icons/exercises/spinal-twist.jpg',
      title: 'Seated Spinal Twist',
      instruction: 'Sit tall, place one hand on the opposite knee, and rotate slowly.',
      duration: '30s'
    }
  ];

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isFiniteNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function clampInt(val, min, max, fallback) {
    var n = typeof val === 'number' ? val : (typeof val === 'string' && val.trim() !== '' ? Number(val) : NaN);
    if (!isFiniteNum(n)) return fallback;
    var f = Math.floor(n);
    if (f < min) return min;
    if (f > max) return max;
    return f;
  }

  function makePromptId(type, nowMs) {
    return 'p-' + type + '-' + Math.floor(isFiniteNum(nowMs) ? nowMs : Date.now()).toString(36);
  }

  function createDefaultReminderSettings() {
    return {
      hydrationEnabled: true,
      hydrationIntervalMin: 15,
      eyeStrainEnabled: true,
      eyeStrainIntervalMin: 20,
      breakExerciseEnabled: true,
      taskNudgeEnabled: true,
      ambientNudgeEnabled: true,
      snoozeMin: 5
    };
  }

  function sanitizeReminderSettings(raw) {
    var d = createDefaultReminderSettings();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;
    return {
      hydrationEnabled: typeof raw.hydrationEnabled === 'boolean' ? raw.hydrationEnabled : d.hydrationEnabled,
      hydrationIntervalMin: clampInt(raw.hydrationIntervalMin, 5, 120, d.hydrationIntervalMin),
      eyeStrainEnabled: typeof raw.eyeStrainEnabled === 'boolean' ? raw.eyeStrainEnabled : d.eyeStrainEnabled,
      eyeStrainIntervalMin: clampInt(raw.eyeStrainIntervalMin, 5, 120, d.eyeStrainIntervalMin),
      breakExerciseEnabled: typeof raw.breakExerciseEnabled === 'boolean' ? raw.breakExerciseEnabled : d.breakExerciseEnabled,
      taskNudgeEnabled: typeof raw.taskNudgeEnabled === 'boolean' ? raw.taskNudgeEnabled : d.taskNudgeEnabled,
      ambientNudgeEnabled: typeof raw.ambientNudgeEnabled === 'boolean' ? raw.ambientNudgeEnabled : d.ambientNudgeEnabled,
      snoozeMin: clampInt(raw.snoozeMin, 1, 30, d.snoozeMin)
    };
  }

  function parsePageFromHash(hash) {
    if (typeof hash !== 'string') return 'focus';
    var cleaned = hash.replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
    if (!cleaned) return 'focus';
    if (hasOwn(VALID_PAGES, cleaned)) return cleaned;
    if (hasOwn(LEGACY_HASH_MAP, cleaned)) return LEGACY_HASH_MAP[cleaned];
    return 'focus';
  }

  function createState(dayKey) {
    return {
      dayKey: typeof dayKey === 'string' && dayKey ? dayKey : '',
      sessionKey: '',
      activePrompt: null,
      lastDismissedAtMs: null,
      lastHydrationElapsedSec: 0,
      lastEyeElapsedSec: 0,
      hydrationSnoozedUntilMs: null,
      eyeSnoozedUntilMs: null,
      breakPromptShownForSession: false,
      taskNudgeShownForSession: false,
      ambientNudgeShownForSession: false,
      goalCelebratedToday: false
    };
  }

  function cloneState(s) {
    return {
      dayKey: s.dayKey,
      sessionKey: s.sessionKey,
      activePrompt: s.activePrompt ? Object.assign({}, s.activePrompt) : null,
      lastDismissedAtMs: s.lastDismissedAtMs,
      lastHydrationElapsedSec: s.lastHydrationElapsedSec,
      lastEyeElapsedSec: s.lastEyeElapsedSec,
      hydrationSnoozedUntilMs: s.hydrationSnoozedUntilMs,
      eyeSnoozedUntilMs: s.eyeSnoozedUntilMs,
      breakPromptShownForSession: s.breakPromptShownForSession,
      taskNudgeShownForSession: s.taskNudgeShownForSession,
      ambientNudgeShownForSession: s.ambientNudgeShownForSession,
      goalCelebratedToday: s.goalCelebratedToday
    };
  }

  function serializeState(state) {
    var s = state ? cloneState(state) : createState('');
    s.activePrompt = null;
    return s;
  }

  function hydrateState(raw, fallbackDayKey) {
    var base = createState(fallbackDayKey);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
    return {
      dayKey: typeof raw.dayKey === 'string' && raw.dayKey ? raw.dayKey : base.dayKey,
      sessionKey: typeof raw.sessionKey === 'string' ? raw.sessionKey : '',
      activePrompt: null,
      lastDismissedAtMs: isFiniteNum(raw.lastDismissedAtMs) ? raw.lastDismissedAtMs : null,
      lastHydrationElapsedSec: isFiniteNum(raw.lastHydrationElapsedSec) ? Math.max(0, Math.floor(raw.lastHydrationElapsedSec)) : 0,
      lastEyeElapsedSec: isFiniteNum(raw.lastEyeElapsedSec) ? Math.max(0, Math.floor(raw.lastEyeElapsedSec)) : 0,
      hydrationSnoozedUntilMs: isFiniteNum(raw.hydrationSnoozedUntilMs) ? raw.hydrationSnoozedUntilMs : null,
      eyeSnoozedUntilMs: isFiniteNum(raw.eyeSnoozedUntilMs) ? raw.eyeSnoozedUntilMs : null,
      breakPromptShownForSession: raw.breakPromptShownForSession === true,
      taskNudgeShownForSession: raw.taskNudgeShownForSession === true,
      ambientNudgeShownForSession: raw.ambientNudgeShownForSession === true,
      goalCelebratedToday: raw.goalCelebratedToday === true
    };
  }

  function pickStretch(stretches, breakIndex) {
    var list = Array.isArray(stretches) && stretches.length > 0 ? stretches : DEFAULT_STRETCHES;
    var idx = isFiniteNum(breakIndex) ? Math.floor(breakIndex) : 0;
    var norm = ((idx % list.length) + list.length) % list.length;
    var item = list[norm];
    return {
      index: norm,
      id: typeof item.id === 'string' ? item.id : '',
      sprite: typeof item.sprite === 'string' ? item.sprite : '',
      title: item.title,
      instruction: item.instruction,
      duration: item.duration
    };
  }

  function buildPrompt(type, ctx, stretchIndexOverride) {
    var nowMs = isFiniteNum(ctx.nowMs) ? ctx.nowMs : Date.now();
    var elapsedSec = isFiniteNum(ctx.elapsedSeconds) ? Math.max(0, Math.floor(ctx.elapsedSeconds)) : 0;
    var reminders = sanitizeReminderSettings(ctx.reminders);
    var snoozeMin = reminders.snoozeMin;

    if (type === 'hydration') {
      var cups = isFiniteNum(ctx.hydrationCups) ? Math.max(0, Math.floor(ctx.hydrationCups)) : 0;
      var target = isFiniteNum(ctx.hydrationTarget) && ctx.hydrationTarget >= 1 ? Math.floor(ctx.hydrationTarget) : 8;
      return {
        id: makePromptId('hydration', nowMs),
        type: 'hydration',
        title: 'Time to Hydrate',
        body: 'Pause for a sip of water to keep focus steady.',
        ctaAccept: 'Yes, drank water',
        ctaSnooze: 'Snooze ' + snoozeMin + 'm',
        ctaDismiss: 'Skip',
        cups: cups,
        target: target,
        triggeredElapsedSec: elapsedSec,
        triggeredAtMs: nowMs
      };
    }

    if (type === 'eyeStrain') {
      return {
        id: makePromptId('eye', nowMs),
        type: 'eyeStrain',
        title: '20-20-20 Eye Care',
        body: 'Gently close and open your eyes 5 times, then look 20 ft away for 20s.',
        hasMiniTimer: true,
        durationSec: 20,
        ctaAccept: 'Done',
        ctaSnooze: 'Snooze ' + snoozeMin + 'm',
        ctaDismiss: 'Skip',
        triggeredElapsedSec: elapsedSec,
        triggeredAtMs: nowMs
      };
    }

    if (type === 'breakExercise') {
      var idx = isFiniteNum(stretchIndexOverride) ? stretchIndexOverride : ctx.breakIndex;
      var stretch = pickStretch(ctx.stretches, idx);
      return {
        id: makePromptId('break', nowMs),
        type: 'breakExercise',
        title: ctx.phase === 'longBreak' ? 'Long Break Reset' : 'Move & Stretch',
        body: stretch.title + ' — ' + stretch.instruction,
        stretch: stretch,
        isLongBreak: ctx.phase === 'longBreak',
        ctaAccept: 'Done',
        ctaSecondary: 'Breathing',
        ctaNext: 'Next tip',
        ctaDismiss: 'Skip',
        triggeredElapsedSec: elapsedSec,
        triggeredAtMs: nowMs
      };
    }

    if (type === 'taskNudge') {
      return {
        id: makePromptId('task', nowMs),
        type: 'taskNudge',
        title: 'No Active Task',
        body: 'Pick or add a task so completed focus sessions count toward it.',
        ctaAccept: 'Pick Task',
        ctaDismiss: 'Skip',
        triggeredElapsedSec: elapsedSec,
        triggeredAtMs: nowMs
      };
    }

    if (type === 'ambientNudge') {
      return {
        id: makePromptId('ambient', nowMs),
        type: 'ambientNudge',
        title: 'Want Background Sound?',
        body: 'Try Rain, Brown Noise, or Pink Noise for fewer distractions.',
        ctaAccept: 'Choose Sound',
        ctaDismiss: 'Keep Silent',
        triggeredElapsedSec: elapsedSec,
        triggeredAtMs: nowMs
      };
    }

    if (type === 'goalReached') {
      return {
        id: makePromptId('goal', nowMs),
        type: 'goalReached',
        title: 'Daily Goal Reached',
        body: 'You hit your focus target for today. Nice consistency!',
        ctaAccept: 'Awesome',
        ctaSecondary: 'View Stats',
        triggeredElapsedSec: elapsedSec,
        triggeredAtMs: nowMs
      };
    }

    return null;
  }

  function evaluate(prevState, ctx) {
    var s = prevState ? cloneState(prevState) : createState(ctx && ctx.dayKey);
    if (!ctx || typeof ctx !== 'object') {
      return { state: s, prompt: s.activePrompt };
    }

    var nowMs = isFiniteNum(ctx.nowMs) ? ctx.nowMs : Date.now();
    var dayKey = typeof ctx.dayKey === 'string' && ctx.dayKey ? ctx.dayKey : s.dayKey;
    var sessionKey = typeof ctx.sessionKey === 'string' ? ctx.sessionKey : '';
    var reminders = sanitizeReminderSettings(ctx.reminders);

    if (dayKey && dayKey !== s.dayKey) {
      s.dayKey = dayKey;
      s.goalCelebratedToday = false;
    }

    if (sessionKey && sessionKey !== s.sessionKey) {
      s.sessionKey = sessionKey;
      s.lastHydrationElapsedSec = 0;
      s.lastEyeElapsedSec = 0;
      s.hydrationSnoozedUntilMs = null;
      s.eyeSnoozedUntilMs = null;
      s.breakPromptShownForSession = false;
      s.taskNudgeShownForSession = false;
      s.ambientNudgeShownForSession = false;
      if (s.activePrompt && s.activePrompt.type !== 'goalReached') {
        s.activePrompt = null;
      }
    }

    if (s.activePrompt) {
      return { state: s, prompt: s.activePrompt };
    }

    var isBreak = ctx.phase === 'shortBreak' || ctx.phase === 'longBreak';
    var isFocus = ctx.phase === 'focus';
    var status = ctx.phaseStatus || 'idle';
    var elapsedSec = isFiniteNum(ctx.elapsedSeconds) ? Math.max(0, Math.floor(ctx.elapsedSeconds)) : 0;

    // 1. Break exercise tip fires right away when a break begins (once per break).
    if (isBreak && (status === 'running' || status === 'idle') && reminders.breakExerciseEnabled && !s.breakPromptShownForSession) {
      s.breakPromptShownForSession = true;
      s.activePrompt = buildPrompt('breakExercise', ctx);
      return { state: s, prompt: s.activePrompt };
    }

    // 2. Daily goal celebration fires once per day when not actively running focus.
    if (ctx.goalMet && !s.goalCelebratedToday && (status === 'idle' || status === 'awaiting_start' || isBreak)) {
      s.goalCelebratedToday = true;
      s.activePrompt = buildPrompt('goalReached', ctx);
      return { state: s, prompt: s.activePrompt };
    }

    // During paused/idle/awaiting_start focus, don't pop up focus reminders.
    if (!isFocus || status !== 'running') {
      return { state: s, prompt: null };
    }

    // Staggering cooldown between consecutive non-break pop-ups.
    if (isFiniteNum(s.lastDismissedAtMs) && nowMs - s.lastDismissedAtMs < COOLDOWN_MS) {
      return { state: s, prompt: null };
    }

    // 3. Hydration reminder during focus.
    if (reminders.hydrationEnabled) {
      var hydrationSnoozed = isFiniteNum(s.hydrationSnoozedUntilMs) && nowMs < s.hydrationSnoozedUntilMs;
      var hydrationSnoozeDue = isFiniteNum(s.hydrationSnoozedUntilMs) && nowMs >= s.hydrationSnoozedUntilMs;
      var hydrationIntervalDue = (elapsedSec - s.lastHydrationElapsedSec) >= (reminders.hydrationIntervalMin * 60);

      if (!hydrationSnoozed && (hydrationSnoozeDue || hydrationIntervalDue)) {
        s.hydrationSnoozedUntilMs = null;
        s.activePrompt = buildPrompt('hydration', ctx);
        return { state: s, prompt: s.activePrompt };
      }
    }

    // 4. 20-20-20 eye-strain / blink tip during focus/deep/flowtime.
    if (reminders.eyeStrainEnabled) {
      var eyeSnoozed = isFiniteNum(s.eyeSnoozedUntilMs) && nowMs < s.eyeSnoozedUntilMs;
      var eyeSnoozeDue = isFiniteNum(s.eyeSnoozedUntilMs) && nowMs >= s.eyeSnoozedUntilMs;
      var eyeIntervalDue = (elapsedSec - s.lastEyeElapsedSec) >= (reminders.eyeStrainIntervalMin * 60);

      if (!eyeSnoozed && (eyeSnoozeDue || eyeIntervalDue)) {
        s.eyeSnoozedUntilMs = null;
        s.activePrompt = buildPrompt('eyeStrain', ctx);
        return { state: s, prompt: s.activePrompt };
      }
    }

    // 5. Subtle nudge if no active task is selected (once per focus session).
    if (reminders.taskNudgeEnabled && !ctx.hasActiveTask && !s.taskNudgeShownForSession) {
      s.taskNudgeShownForSession = true;
      s.activePrompt = buildPrompt('taskNudge', ctx);
      return { state: s, prompt: s.activePrompt };
    }

    // 6. Subtle nudge if ambient sound is off (once per focus session).
    if (reminders.ambientNudgeEnabled && ctx.ambientKind === 'off' && !s.ambientNudgeShownForSession) {
      s.ambientNudgeShownForSession = true;
      s.activePrompt = buildPrompt('ambientNudge', ctx);
      return { state: s, prompt: s.activePrompt };
    }

    return { state: s, prompt: null };
  }

  function resolvePrompt(prevState, action, meta) {
    var s = prevState ? cloneState(prevState) : createState('');
    var prompt = s.activePrompt;
    var info = meta && typeof meta === 'object' ? meta : {};
    var nowMs = isFiniteNum(info.nowMs) ? info.nowMs : Date.now();
    var dayKey = typeof info.dayKey === 'string' && info.dayKey ? info.dayKey : s.dayKey;
    var snoozeMin = clampInt(info.snoozeMin, 1, 30, 5);

    if (!prompt) {
      return { state: s, prompt: null, logEvent: null };
    }

    if (prompt.isPreview === true) {
      s.activePrompt = null;
      return { state: s, prompt: null, logEvent: null };
    }

    var logEvent = null;
    var normalizedAction = action === 'accept' || action === 'snooze' || action === 'skip' ? action : 'skip';

    if (prompt.type === 'hydration') {
      var response = normalizedAction === 'accept' ? 'yes' : (normalizedAction === 'snooze' ? 'snooze' : 'skip');
      logEvent = {
        category: 'hydration',
        entry: {
          id: prompt.id,
          atMs: nowMs,
          dayKey: dayKey,
          response: response,
          source: 'prompt',
          cupsAfter: isFiniteNum(info.cupsAfter) ? Math.max(0, Math.floor(info.cupsAfter)) : prompt.cups
        }
      };
      if (normalizedAction === 'snooze') {
        s.hydrationSnoozedUntilMs = nowMs + snoozeMin * 60 * 1000;
      } else {
        s.hydrationSnoozedUntilMs = null;
        s.lastHydrationElapsedSec = isFiniteNum(prompt.triggeredElapsedSec) ? prompt.triggeredElapsedSec : s.lastHydrationElapsedSec;
      }
    } else if (prompt.type === 'eyeStrain') {
      var eyeResp = normalizedAction === 'accept' ? 'done' : (normalizedAction === 'snooze' ? 'snooze' : 'skip');
      logEvent = {
        category: 'wellness',
        entry: {
          id: prompt.id,
          atMs: nowMs,
          dayKey: dayKey,
          kind: 'eye_rest',
          response: eyeResp,
          detail: '20-20-20'
        }
      };
      if (normalizedAction === 'snooze') {
        s.eyeSnoozedUntilMs = nowMs + snoozeMin * 60 * 1000;
      } else {
        s.eyeSnoozedUntilMs = null;
        s.lastEyeElapsedSec = isFiniteNum(prompt.triggeredElapsedSec) ? prompt.triggeredElapsedSec : s.lastEyeElapsedSec;
      }
    } else if (prompt.type === 'breakExercise') {
      var stretchTitle = prompt.stretch && prompt.stretch.title ? prompt.stretch.title : 'Stretch';
      var stretchResp = normalizedAction === 'accept' ? 'done' : 'skip';
      logEvent = {
        category: 'wellness',
        entry: {
          id: prompt.id,
          atMs: nowMs,
          dayKey: dayKey,
          kind: 'stretch',
          response: stretchResp,
          detail: stretchTitle
        }
      };
    }

    s.activePrompt = null;
    s.lastDismissedAtMs = nowMs;

    return { state: s, prompt: null, logEvent: logEvent };
  }

  var api = {
    COOLDOWN_MS: COOLDOWN_MS,
    createDefaultReminderSettings: createDefaultReminderSettings,
    sanitizeReminderSettings: sanitizeReminderSettings,
    parsePageFromHash: parsePageFromHash,
    createState: createState,
    serializeState: serializeState,
    hydrateState: hydrateState,
    buildPrompt: buildPrompt,
    evaluate: evaluate,
    resolvePrompt: resolvePrompt
  };

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.PromptEngine = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
