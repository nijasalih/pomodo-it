/* Pomodo It — TimerEngine (T1 + T2 + T4)
 * Pure, DOM-free, timestamp-driven state reducer.
 * Classic ordered IIFE attached to window.PomodoIt.TimerEngine (works on HTTPS, localhost, and file://).
 */
(function (root) {
  'use strict';

  var DEFAULT_LONG_BREAK_INTERVAL = 4;
  var MAX_BREAK_DEBT_MIN = 60;
  var BREAK_DEBT_REDEEM_CHUNK_MIN = 5;
  var FLOWTIME_MIN_POMO_SEC = 300;
  var FLOWTIME_BREAK_DIVISOR_SEC = 300;

  var MIN_FOCUS_SEC = 60;
  var MAX_FOCUS_SEC = 180 * 60;
  var MIN_SHORT_BREAK_SEC = 60;
  var MAX_SHORT_BREAK_SEC = 60 * 60;
  var MIN_LONG_BREAK_SEC = 60;
  var MAX_LONG_BREAK_SEC = 120 * 60;

  var CLASSIC_DURATIONS_SEC = {
    focus: 25 * 60,
    shortBreak: 5 * 60,
    longBreak: 15 * 60
  };

  var PRESETS = {
    classic: {
      id: 'classic',
      label: 'Classic',
      mode: 'countdown',
      durationsSec: { focus: 25 * 60, shortBreak: 5 * 60, longBreak: 15 * 60 },
      longBreakInterval: 4
    },
    deep: {
      id: 'deep',
      label: 'Deep Work',
      mode: 'countdown',
      durationsSec: { focus: 50 * 60, shortBreak: 10 * 60, longBreak: 20 * 60 },
      longBreakInterval: 4
    },
    flowtime: {
      id: 'flowtime',
      label: 'Flowtime',
      mode: 'flowtime',
      durationsSec: { focus: null, shortBreak: 5 * 60, longBreak: 15 * 60 },
      longBreakInterval: 4
    },
    custom: {
      id: 'custom',
      label: 'Custom',
      mode: 'countdown',
      durationsSec: { focus: 25 * 60, shortBreak: 5 * 60, longBreak: 15 * 60 },
      longBreakInterval: 4
    }
  };

  var VALID_PHASES = { focus: true, shortBreak: true, longBreak: true };
  var VALID_STATUSES = { idle: true, running: true, paused: true, awaiting_start: true };
  var VALID_PRESETS = { classic: true, deep: true, flowtime: true, custom: true };

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function isFiniteNumber(val) {
    return typeof val === 'number' && isFinite(val);
  }

  function resolveNow(nowMs) {
    return isFiniteNumber(nowMs) ? nowMs : Date.now();
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function parseFiniteNumber(val) {
    if (typeof val === 'number') return isFinite(val) ? val : NaN;
    if (typeof val === 'string' && val.trim() !== '') {
      var parsed = Number(val);
      return isFinite(parsed) ? parsed : NaN;
    }
    return NaN;
  }

  function clampNumber(val, min, max, fallback) {
    var num = parseFiniteNumber(val);
    if (!isFiniteNumber(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function clampInt(val, min, max, fallback) {
    var num = parseFiniteNumber(val);
    if (!isFiniteNumber(num)) return fallback;
    var floored = Math.floor(num);
    if (floored < min) return min;
    if (floored > max) return max;
    return floored;
  }

  function formatDayKey(timestampMs) {
    var d = new Date(timestampMs);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function sanitizeDurationsSec(raw, presetId, fallback) {
    var fb = fallback || CLASSIC_DURATIONS_SEC;
    var src = raw && typeof raw === 'object' ? raw : {};
    var focusVal = hasOwn(src, 'focus') ? src.focus : fb.focus;
    var shortVal = hasOwn(src, 'shortBreak') ? src.shortBreak : fb.shortBreak;
    var longVal = hasOwn(src, 'longBreak') ? src.longBreak : fb.longBreak;

    return {
      focus: presetId === 'flowtime'
        ? null
        : clampInt(focusVal, MIN_FOCUS_SEC, MAX_FOCUS_SEC, isFiniteNumber(fb.focus) ? fb.focus : CLASSIC_DURATIONS_SEC.focus),
      shortBreak: clampInt(shortVal, MIN_SHORT_BREAK_SEC, MAX_SHORT_BREAK_SEC, isFiniteNumber(fb.shortBreak) ? fb.shortBreak : CLASSIC_DURATIONS_SEC.shortBreak),
      longBreak: clampInt(longVal, MIN_LONG_BREAK_SEC, MAX_LONG_BREAK_SEC, isFiniteNumber(fb.longBreak) ? fb.longBreak : CLASSIC_DURATIONS_SEC.longBreak)
    };
  }

  function durationsFromMinutes(rawMin, presetId, fallbackSec) {
    var fb = fallbackSec || CLASSIC_DURATIONS_SEC;
    var src = rawMin && typeof rawMin === 'object' ? rawMin : {};
    var fNum = hasOwn(src, 'focus') ? parseFiniteNumber(src.focus) : NaN;
    var sNum = hasOwn(src, 'shortBreak') ? parseFiniteNumber(src.shortBreak) : NaN;
    var lNum = hasOwn(src, 'longBreak') ? parseFiniteNumber(src.longBreak) : NaN;
    var focusMin = isFiniteNumber(fNum) ? Math.round(fNum) * 60 : fb.focus;
    var shortMin = isFiniteNumber(sNum) ? Math.round(sNum) * 60 : fb.shortBreak;
    var longMin = isFiniteNumber(lNum) ? Math.round(lNum) * 60 : fb.longBreak;

    return sanitizeDurationsSec(
      { focus: focusMin, shortBreak: shortMin, longBreak: longMin },
      presetId,
      fb
    );
  }

  function copyDurationsSec(durations) {
    return {
      focus: durations.focus,
      shortBreak: durations.shortBreak,
      longBreak: durations.longBreak
    };
  }

  function durationsEqual(a, b) {
    if (!a || !b) return a === b;
    return a.focus === b.focus && a.shortBreak === b.shortBreak && a.longBreak === b.longBreak;
  }

  function isFlowtimeFocus(state) {
    return state.presetId === 'flowtime' && state.phase === 'focus';
  }

  function isBreakPhase(phase) {
    return phase === 'shortBreak' || phase === 'longBreak';
  }

  function isFocusLocked(state) {
    return Boolean(
      state.strictMode &&
      state.phase === 'focus' &&
      (state.phaseStatus === 'running' || state.phaseStatus === 'awaiting_start')
    );
  }

  function getBasePlannedSec(state) {
    if (isFlowtimeFocus(state)) return null;
    if (isBreakPhase(state.phase) && isFiniteNumber(state.suggestedBreakMinutes) && state.suggestedBreakMinutes >= 1) {
      return Math.round(state.suggestedBreakMinutes) * 60;
    }
    var table = state.durationsSec || CLASSIC_DURATIONS_SEC;
    if (hasOwn(table, state.phase) && isFiniteNumber(table[state.phase]) && table[state.phase] > 0) {
      return table[state.phase];
    }
    return hasOwn(CLASSIC_DURATIONS_SEC, state.phase) ? CLASSIC_DURATIONS_SEC[state.phase] : CLASSIC_DURATIONS_SEC.focus;
  }

  function getEffectivePlannedMs(state) {
    if (isFlowtimeFocus(state)) return null;
    if (isFiniteNumber(state.plannedOverrideMs) && state.plannedOverrideMs > 0) {
      return state.plannedOverrideMs;
    }
    return getBasePlannedSec(state) * 1000;
  }

  function computeElapsedMs(state, nowMs) {
    var base = isFiniteNumber(state.elapsedBeforePauseMs) && state.elapsedBeforePauseMs >= 0
      ? state.elapsedBeforePauseMs
      : 0;
    if (
      (state.phaseStatus === 'running' || state.phaseStatus === 'awaiting_start') &&
      isFiniteNumber(state.segmentStartedAtMs)
    ) {
      return base + Math.max(0, nowMs - state.segmentStartedAtMs);
    }
    return base;
  }

  function isPhaseOverdue(state, elapsedMs, plannedMs) {
    if (isFlowtimeFocus(state) || plannedMs === null) return false;
    return state.phaseStatus === 'awaiting_start' ||
      (state.phaseStatus === 'running' && elapsedMs >= plannedMs);
  }

  function computeNextPhase(phase, completedFocusInCycle, longBreakInterval) {
    if (phase === 'focus') {
      var nextCount = completedFocusInCycle + 1;
      return nextCount >= longBreakInterval ? 'longBreak' : 'shortBreak';
    }
    return 'focus';
  }

  function computeSuggestedBreakMinutes(actualSeconds) {
    var secs = isFiniteNumber(actualSeconds) && actualSeconds > 0 ? actualSeconds : 0;
    return Math.max(1, Math.round(secs / FLOWTIME_BREAK_DIVISOR_SEC));
  }

  function sanitizeTaskId(val) {
    if (typeof val !== 'string') return null;
    var trimmed = val.trim();
    return trimmed ? trimmed : null;
  }

  function sanitizeReason(val, fallback) {
    if (typeof val !== 'string') return fallback;
    var trimmed = val.trim();
    return trimmed ? trimmed : fallback;
  }

  function extractTaskSnapshot(action) {
    var snap = action && action.taskSnapshot;
    if (!snap || typeof snap !== 'object') {
      return { taskTitle: null, taskTag: null };
    }
    var title = typeof snap.title === 'string' && snap.title.trim() ? snap.title.trim() : null;
    var tag = typeof snap.tag === 'string' && snap.tag.trim() ? snap.tag.trim() : null;
    return { taskTitle: title, taskTag: tag };
  }

  function cloneState(state, patch) {
    return Object.assign({}, state, patch);
  }

  function applyPendingPresetPatch(state) {
    if (!state.pendingPresetId) {
      return {};
    }
    var nextPresetId = hasOwn(VALID_PRESETS, state.pendingPresetId) ? state.pendingPresetId : state.presetId;
    var nextDurations = state.pendingDurationsSec
      ? sanitizeDurationsSec(state.pendingDurationsSec, nextPresetId, state.durationsSec)
      : copyDurationsSec(PRESETS[nextPresetId].durationsSec);
    var nextInterval = isFiniteNumber(state.pendingLongBreakInterval)
      ? clampInt(state.pendingLongBreakInterval, 1, 24, state.longBreakInterval)
      : state.longBreakInterval;

    return {
      presetId: nextPresetId,
      durationsSec: nextDurations,
      longBreakInterval: nextInterval,
      pendingPresetId: null,
      pendingDurationsSec: null,
      pendingLongBreakInterval: null
    };
  }

  function canDeleteTask(state, taskId) {
    if (!state || !isFocusLocked(state)) return true;
    if (taskId === null || taskId === undefined || taskId === '') return true;
    return state.activeTaskId !== taskId;
  }

  function createInitialState() {
    return {
      phase: 'focus',
      phaseStatus: 'idle',
      alarmActive: false,
      presetId: 'classic',
      pendingPresetId: null,
      pendingDurationsSec: null,
      pendingLongBreakInterval: null,
      durationsSec: {
        focus: CLASSIC_DURATIONS_SEC.focus,
        shortBreak: CLASSIC_DURATIONS_SEC.shortBreak,
        longBreak: CLASSIC_DURATIONS_SEC.longBreak
      },
      longBreakInterval: DEFAULT_LONG_BREAK_INTERVAL,
      completedFocusInCycle: 0,
      segmentStartedAtMs: null,
      elapsedBeforePauseMs: 0,
      targetEndMs: null,
      plannedOverrideMs: null,
      extraAddedMs: 0,
      redeemedDebtMs: 0,
      breakDebtMinutes: 0,
      strictMode: false,
      activeTaskId: null,
      suggestedBreakMinutes: null,
      lastFocusDurationSec: null
    };
  }

  function sanitizeState(raw) {
    var base = createInitialState();
    if (!raw || typeof raw !== 'object') return base;

    var phase = typeof raw.phase === 'string' && hasOwn(VALID_PHASES, raw.phase) ? raw.phase : 'focus';
    var status = typeof raw.phaseStatus === 'string' && hasOwn(VALID_STATUSES, raw.phaseStatus) ? raw.phaseStatus : 'idle';
    var presetId = typeof raw.presetId === 'string' && hasOwn(VALID_PRESETS, raw.presetId) ? raw.presetId : 'classic';
    var pendingPresetId = typeof raw.pendingPresetId === 'string' && hasOwn(VALID_PRESETS, raw.pendingPresetId)
      ? raw.pendingPresetId
      : null;

    var presetDefaults = PRESETS[presetId].durationsSec;
    var durationsSec = sanitizeDurationsSec(raw.durationsSec, presetId, presetDefaults);
    var pendingDurationsSec = pendingPresetId
      ? sanitizeDurationsSec(raw.pendingDurationsSec, pendingPresetId, PRESETS[pendingPresetId].durationsSec)
      : null;
    var pendingLongBreakInterval = pendingPresetId && isFiniteNumber(parseFiniteNumber(raw.pendingLongBreakInterval))
      ? clampInt(raw.pendingLongBreakInterval, 1, 24, DEFAULT_LONG_BREAK_INTERVAL)
      : null;

    var segStart = isFiniteNumber(raw.segmentStartedAtMs) ? raw.segmentStartedAtMs : null;
    var targetEnd = isFiniteNumber(raw.targetEndMs) ? raw.targetEndMs : null;
    var safeElapsed = clampNumber(raw.elapsedBeforePauseMs, 0, Infinity, 0);
    if (!isFiniteNumber(safeElapsed)) safeElapsed = 0;
    var alarmActive = Boolean(raw.alarmActive);

    var plannedOverrideMs = isFiniteNumber(raw.plannedOverrideMs) && raw.plannedOverrideMs > 0
      ? raw.plannedOverrideMs
      : null;
    var extraAddedMs = isFiniteNumber(raw.extraAddedMs) && raw.extraAddedMs >= 0
      ? raw.extraAddedMs
      : 0;
    var redeemedDebtMs = isFiniteNumber(raw.redeemedDebtMs) && raw.redeemedDebtMs >= 0
      ? raw.redeemedDebtMs
      : 0;
    var suggestedBreakMinutes = isFiniteNumber(raw.suggestedBreakMinutes) && raw.suggestedBreakMinutes >= 1
      ? clampInt(Math.round(raw.suggestedBreakMinutes), 1, 180, null)
      : null;
    var lastFocusDurationSec = isFiniteNumber(raw.lastFocusDurationSec) && raw.lastFocusDurationSec >= 0
      ? Math.floor(raw.lastFocusDurationSec)
      : null;

    // Normalize corrupted active states missing their anchor timestamp so timer cannot freeze.
    if ((status === 'running' || status === 'awaiting_start') && segStart === null) {
      status = 'idle';
      alarmActive = false;
      safeElapsed = 0;
      targetEnd = null;
    }

    // Flowtime focus cannot sit in awaiting_start.
    if (presetId === 'flowtime' && phase === 'focus' && status === 'awaiting_start') {
      status = 'paused';
      alarmActive = false;
      targetEnd = null;
    }

    return {
      phase: phase,
      phaseStatus: status,
      alarmActive: status === 'awaiting_start' ? alarmActive : false,
      presetId: presetId,
      pendingPresetId: pendingPresetId,
      pendingDurationsSec: pendingDurationsSec,
      pendingLongBreakInterval: pendingLongBreakInterval,
      durationsSec: durationsSec,
      longBreakInterval: clampInt(raw.longBreakInterval, 1, 24, DEFAULT_LONG_BREAK_INTERVAL),
      completedFocusInCycle: clampInt(raw.completedFocusInCycle, 0, 24, 0),
      segmentStartedAtMs: segStart,
      elapsedBeforePauseMs: safeElapsed,
      targetEndMs: presetId === 'flowtime' && phase === 'focus' ? null : targetEnd,
      plannedOverrideMs: plannedOverrideMs,
      extraAddedMs: extraAddedMs,
      redeemedDebtMs: redeemedDebtMs,
      breakDebtMinutes: clampInt(raw.breakDebtMinutes, 0, MAX_BREAK_DEBT_MIN, 0),
      strictMode: Boolean(raw.strictMode),
      activeTaskId: sanitizeTaskId(raw.activeTaskId),
      suggestedBreakMinutes: suggestedBreakMinutes,
      lastFocusDurationSec: lastFocusDurationSec
    };
  }

  function getSnapshot(state, nowMs) {
    var now = resolveNow(nowMs);
    var flowFocus = isFlowtimeFocus(state);
    var isBreak = isBreakPhase(state.phase);
    var focusLocked = isFocusLocked(state);
    var effectivePlannedMs = getEffectivePlannedMs(state);
    var elapsedMs = state.phaseStatus === 'idle' ? 0 : computeElapsedMs(state, now);
    var elapsedSeconds = Math.floor(elapsedMs / 1000);
    var isOverdue = !flowFocus && isPhaseOverdue(state, elapsedMs, effectivePlannedMs);
    var remainingMs = flowFocus ? null : (isOverdue ? 0 : Math.max(0, effectivePlannedMs - elapsedMs));
    var overtimeMs = flowFocus ? 0 : (isOverdue ? Math.max(0, elapsedMs - effectivePlannedMs) : 0);

    return {
      phase: state.phase,
      phaseStatus: state.phaseStatus,
      alarmActive: Boolean(state.alarmActive),
      presetId: state.presetId,
      pendingPresetId: state.pendingPresetId,
      isFlowtimeFocus: flowFocus,
      plannedSeconds: flowFocus ? null : Math.round(effectivePlannedMs / 1000),
      elapsedSeconds: elapsedSeconds,
      remainingSeconds: flowFocus ? null : Math.ceil(remainingMs / 1000),
      overtimeSeconds: flowFocus ? 0 : Math.floor(overtimeMs / 1000),
      progress: flowFocus ? 0 : (effectivePlannedMs > 0 ? Math.min(1, elapsedMs / effectivePlannedMs) : 1),
      suggestedBreakMinutes: flowFocus
        ? computeSuggestedBreakMinutes(elapsedSeconds)
        : state.suggestedBreakMinutes,
      breakDebtMinutes: state.breakDebtMinutes,
      strictMode: Boolean(state.strictMode),
      activeTaskId: state.activeTaskId,
      canExtend: !flowFocus && state.phaseStatus !== 'idle',
      canPause: state.phaseStatus === 'running' && !(state.strictMode && state.phase === 'focus'),
      canSwitchTask: !focusLocked,
      canResetCycle: !focusLocked,
      canToggleStrict: state.phaseStatus === 'idle',
      canRedeemDebt: isBreak && state.breakDebtMinutes > 0 &&
        (state.phaseStatus === 'idle' || state.phaseStatus === 'running' || state.phaseStatus === 'awaiting_start'),
      nextPhase: computeNextPhase(state.phase, state.completedFocusInCycle, state.longBreakInterval),
      completedFocusInCycle: state.completedFocusInCycle,
      longBreakInterval: state.longBreakInterval
    };
  }

  function dispatch(state, action, nowMs) {
    var now = resolveNow(nowMs);
    if (!action || typeof action.type !== 'string') {
      return { state: state, events: [] };
    }

    var flowFocus = isFlowtimeFocus(state);
    var basePlannedSec = getBasePlannedSec(state);
    var effectivePlannedMs = getEffectivePlannedMs(state);
    var elapsedMs = computeElapsedMs(state, now);

    switch (action.type) {
      case 'START': {
        if (state.phaseStatus !== 'idle') {
          return { state: state, events: [] };
        }
        return {
          state: cloneState(state, {
            phaseStatus: 'running',
            alarmActive: false,
            elapsedBeforePauseMs: 0,
            segmentStartedAtMs: now,
            targetEndMs: flowFocus ? null : now + effectivePlannedMs
          }),
          events: []
        };
      }

      case 'PAUSE': {
        if (state.phaseStatus !== 'running') {
          return { state: state, events: [] };
        }
        if (state.strictMode && state.phase === 'focus') {
          return { state: state, events: [] };
        }
        if (!flowFocus && elapsedMs >= effectivePlannedMs) {
          return {
            state: cloneState(state, {
              phaseStatus: 'awaiting_start',
              alarmActive: true
            }),
            events: [{ type: 'phase_completed', phase: state.phase }]
          };
        }
        return {
          state: cloneState(state, {
            phaseStatus: 'paused',
            elapsedBeforePauseMs: elapsedMs,
            segmentStartedAtMs: null,
            targetEndMs: null
          }),
          events: [{
            type: 'interruption_logged',
            entry: {
              kind: 'pause',
              phase: state.phase,
              reason: sanitizeReason(action.reason, 'Paused'),
              atMs: now,
              dayKey: formatDayKey(now)
            }
          }]
        };
      }

      case 'RESUME': {
        if (state.phaseStatus !== 'paused') {
          return { state: state, events: [] };
        }
        var remainingMs = flowFocus ? null : Math.max(0, effectivePlannedMs - state.elapsedBeforePauseMs);
        return {
          state: cloneState(state, {
            phaseStatus: 'running',
            segmentStartedAtMs: now,
            targetEndMs: flowFocus ? null : now + remainingMs
          }),
          events: []
        };
      }

      case 'TICK': {
        if (flowFocus) {
          return { state: state, events: [] };
        }
        if (state.phaseStatus === 'running' && elapsedMs >= effectivePlannedMs) {
          return {
            state: cloneState(state, {
              phaseStatus: 'awaiting_start',
              alarmActive: true
            }),
            events: [{ type: 'phase_completed', phase: state.phase }]
          };
        }
        return { state: state, events: [] };
      }

      case 'DISMISS': {
        if (state.phaseStatus !== 'awaiting_start' || !state.alarmActive) {
          return { state: state, events: [] };
        }
        return {
          state: cloneState(state, { alarmActive: false }),
          events: []
        };
      }

      case 'STOP_FLOWTIME': {
        if (!flowFocus || (state.phaseStatus !== 'running' && state.phaseStatus !== 'paused')) {
          return { state: state, events: [] };
        }
        var flowActualSeconds = Math.floor(elapsedMs / 1000);
        var countsAsPomo = flowActualSeconds >= FLOWTIME_MIN_POMO_SEC;
        var suggestedMin = computeSuggestedBreakMinutes(flowActualSeconds);
        var flowNextCycle = countsAsPomo
          ? state.completedFocusInCycle + 1
          : state.completedFocusInCycle;
        var flowNextPhase = countsAsPomo && flowNextCycle >= state.longBreakInterval
          ? 'longBreak'
          : 'shortBreak';
        var startBreak = action.startBreak !== false;
        var flowTaskSnap = extractTaskSnapshot(action);
        var pendingAfterFlow = applyPendingPresetPatch(state);

        var flowLog = {
          phase: 'focus',
          plannedSeconds: null,
          actualSeconds: flowActualSeconds,
          endedAtMs: now,
          dayKey: formatDayKey(now),
          status: 'completed',
          countsAsPomodoro: countsAsPomo,
          taskTitle: flowTaskSnap.taskTitle,
          taskTag: flowTaskSnap.taskTag
        };

        return {
          state: cloneState(state, Object.assign({
            phase: flowNextPhase,
            phaseStatus: startBreak ? 'running' : 'idle',
            alarmActive: false,
            completedFocusInCycle: flowNextCycle,
            elapsedBeforePauseMs: 0,
            segmentStartedAtMs: startBreak ? now : null,
            targetEndMs: startBreak ? now + suggestedMin * 60 * 1000 : null,
            plannedOverrideMs: null,
            extraAddedMs: 0,
            redeemedDebtMs: 0,
            suggestedBreakMinutes: suggestedMin,
            lastFocusDurationSec: flowActualSeconds
          }, pendingAfterFlow)),
          events: [{ type: 'session_logged', log: flowLog }]
        };
      }

      case 'ADVANCE': {
        if (flowFocus || !isPhaseOverdue(state, elapsedMs, effectivePlannedMs)) {
          return { state: state, events: [] };
        }

        var completedPhase = state.phase;
        var actualSeconds = Math.floor(elapsedMs / 1000);
        var nextPhase = computeNextPhase(completedPhase, state.completedFocusInCycle, state.longBreakInterval);
        var nextCycle = state.completedFocusInCycle;
        if (completedPhase === 'focus') {
          nextCycle = state.completedFocusInCycle + 1;
        } else if (completedPhase === 'longBreak') {
          nextCycle = 0;
        }

        var pendingAfterAdv = applyPendingPresetPatch(state);
        var nextStatePresetId = pendingAfterAdv.presetId || state.presetId;
        var nextStateDurations = pendingAfterAdv.durationsSec || state.durationsSec;
        var nextIsFlowFocus = nextStatePresetId === 'flowtime' && nextPhase === 'focus';
        var nextPlannedMs = nextIsFlowFocus
          ? null
          : nextStateDurations[nextPhase] * 1000;
        var advTaskSnap = extractTaskSnapshot(action);

        var logEntry = {
          phase: completedPhase,
          plannedSeconds: basePlannedSec,
          actualSeconds: actualSeconds,
          endedAtMs: now,
          dayKey: formatDayKey(now),
          status: 'completed',
          countsAsPomodoro: completedPhase === 'focus',
          taskTitle: advTaskSnap.taskTitle,
          taskTag: advTaskSnap.taskTag
        };

        return {
          state: cloneState(state, Object.assign({
            phase: nextPhase,
            phaseStatus: 'running',
            alarmActive: false,
            completedFocusInCycle: nextCycle,
            elapsedBeforePauseMs: 0,
            segmentStartedAtMs: now,
            targetEndMs: nextIsFlowFocus ? null : now + nextPlannedMs,
            plannedOverrideMs: null,
            extraAddedMs: 0,
            redeemedDebtMs: 0,
            suggestedBreakMinutes: null,
            lastFocusDurationSec: completedPhase === 'focus' ? actualSeconds : state.lastFocusDurationSec
          }, pendingAfterAdv)),
          events: [{ type: 'session_logged', log: logEntry }]
        };
      }

      case 'EXTEND': {
        if (flowFocus || state.phaseStatus === 'idle') {
          return { state: state, events: [] };
        }
        var addMinutes = Number(action.minutes);
        if (addMinutes !== 1 && addMinutes !== 5) {
          return { state: state, events: [] };
        }
        var addMs = addMinutes * 60 * 1000;
        var extPlannedMs;
        var extStatus = state.phaseStatus;
        var extAlarm = state.alarmActive;
        var extTargetEnd = state.targetEndMs;

        if (state.phaseStatus === 'awaiting_start' || (state.phaseStatus === 'running' && elapsedMs >= effectivePlannedMs)) {
          // Retain already-elapsed overtime and grant a full fresh +addMs countdown.
          extPlannedMs = elapsedMs + addMs;
          extStatus = 'running';
          extAlarm = false;
          extTargetEnd = now + addMs;
        } else if (state.phaseStatus === 'running') {
          extPlannedMs = effectivePlannedMs + addMs;
          extTargetEnd = now + Math.max(0, extPlannedMs - elapsedMs);
        } else {
          // paused
          extPlannedMs = effectivePlannedMs + addMs;
          extTargetEnd = null;
        }

        return {
          state: cloneState(state, {
            phaseStatus: extStatus,
            alarmActive: extAlarm,
            plannedOverrideMs: extPlannedMs,
            extraAddedMs: (state.extraAddedMs || 0) + addMs,
            targetEndMs: extTargetEnd
          }),
          events: []
        };
      }

      case 'SKIP_BREAK': {
        if (!isBreakPhase(state.phase)) {
          return { state: state, events: [] };
        }
        var breakBaseMs = basePlannedSec * 1000;
        var owedBasisMs = breakBaseMs + (state.redeemedDebtMs || 0);
        var breakElapsedMs = state.phaseStatus === 'idle' ? 0 : elapsedMs;
        var remainingOwedMs = Math.max(0, owedBasisMs - breakElapsedMs);
        var accruedMin = Math.round(remainingOwedMs / 60000);
        var updatedDebt = Math.min(MAX_BREAK_DEBT_MIN, (state.breakDebtMinutes || 0) + accruedMin);
        var nextCycleAfterSkip = state.phase === 'longBreak' ? 0 : state.completedFocusInCycle;
        var pendingAfterSkip = applyPendingPresetPatch(state);

        return {
          state: cloneState(state, Object.assign({
            phase: 'focus',
            phaseStatus: 'idle',
            alarmActive: false,
            completedFocusInCycle: nextCycleAfterSkip,
            elapsedBeforePauseMs: 0,
            segmentStartedAtMs: null,
            targetEndMs: null,
            plannedOverrideMs: null,
            extraAddedMs: 0,
            redeemedDebtMs: 0,
            suggestedBreakMinutes: null,
            breakDebtMinutes: updatedDebt
          }, pendingAfterSkip)),
          events: [{ type: 'break_skipped', accruedMinutes: accruedMin, breakDebtMinutes: updatedDebt }]
        };
      }

      case 'REDEEM_DEBT': {
        if (
          !isBreakPhase(state.phase) ||
          (state.phaseStatus !== 'idle' && state.phaseStatus !== 'running' && state.phaseStatus !== 'awaiting_start') ||
          state.breakDebtMinutes <= 0
        ) {
          return { state: state, events: [] };
        }
        var chunkMin = Math.min(BREAK_DEBT_REDEEM_CHUNK_MIN, state.breakDebtMinutes);
        var chunkMs = chunkMin * 60 * 1000;
        var debtLeft = Math.max(0, state.breakDebtMinutes - chunkMin);
        var rdPlannedMs;
        var rdStatus = state.phaseStatus;
        var rdAlarm = state.alarmActive;
        var rdTargetEnd = state.targetEndMs;

        if (state.phaseStatus === 'awaiting_start' || (state.phaseStatus === 'running' && elapsedMs >= effectivePlannedMs)) {
          rdPlannedMs = elapsedMs + chunkMs;
          rdStatus = 'running';
          rdAlarm = false;
          rdTargetEnd = now + chunkMs;
        } else if (state.phaseStatus === 'running') {
          rdPlannedMs = effectivePlannedMs + chunkMs;
          rdTargetEnd = now + Math.max(0, rdPlannedMs - elapsedMs);
        } else {
          // idle
          rdPlannedMs = effectivePlannedMs + chunkMs;
          rdTargetEnd = null;
        }

        return {
          state: cloneState(state, {
            phaseStatus: rdStatus,
            alarmActive: rdAlarm,
            plannedOverrideMs: rdPlannedMs,
            redeemedDebtMs: (state.redeemedDebtMs || 0) + chunkMs,
            breakDebtMinutes: debtLeft,
            targetEndMs: rdTargetEnd
          }),
          events: []
        };
      }

      case 'SET_PRESET': {
        var reqPresetId = typeof action.presetId === 'string' && hasOwn(VALID_PRESETS, action.presetId)
          ? action.presetId
          : null;
        if (!reqPresetId) {
          return { state: state, events: [] };
        }

        var presetDef = PRESETS[reqPresetId];
        var nextDurationsSec;
        var nextInterval;

        if (reqPresetId === 'custom') {
          nextDurationsSec = action.durationsMin && typeof action.durationsMin === 'object'
            ? durationsFromMinutes(action.durationsMin, 'custom', state.durationsSec)
            : sanitizeDurationsSec(state.durationsSec, 'custom', CLASSIC_DURATIONS_SEC);
          nextInterval = action.longBreakInterval !== undefined
            ? clampInt(action.longBreakInterval, 1, 24, state.longBreakInterval)
            : state.longBreakInterval;
        } else {
          nextDurationsSec = copyDurationsSec(presetDef.durationsSec);
          nextInterval = presetDef.longBreakInterval;
        }

        if (state.phaseStatus === 'idle') {
          return {
            state: cloneState(state, {
              presetId: reqPresetId,
              durationsSec: nextDurationsSec,
              longBreakInterval: nextInterval,
              pendingPresetId: null,
              pendingDurationsSec: null,
              pendingLongBreakInterval: null,
              plannedOverrideMs: null,
              extraAddedMs: 0,
              redeemedDebtMs: 0,
              suggestedBreakMinutes: null
            }),
            events: []
          };
        }

        // While non-idle, defer preset switch to upcoming phases only.
        if (
          reqPresetId === state.presetId &&
          durationsEqual(nextDurationsSec, state.durationsSec) &&
          nextInterval === state.longBreakInterval
        ) {
          return {
            state: cloneState(state, {
              pendingPresetId: null,
              pendingDurationsSec: null,
              pendingLongBreakInterval: null
            }),
            events: []
          };
        }

        return {
          state: cloneState(state, {
            pendingPresetId: reqPresetId,
            pendingDurationsSec: nextDurationsSec,
            pendingLongBreakInterval: nextInterval
          }),
          events: []
        };
      }

      case 'SET_STRICT_MODE': {
        if (state.phaseStatus !== 'idle') {
          return { state: state, events: [] };
        }
        return {
          state: cloneState(state, { strictMode: Boolean(action.enabled) }),
          events: []
        };
      }

      case 'SET_ACTIVE_TASK': {
        if (isFocusLocked(state)) {
          return { state: state, events: [] };
        }
        return {
          state: cloneState(state, { activeTaskId: sanitizeTaskId(action.taskId) }),
          events: []
        };
      }

      case 'CANCEL': {
        if (state.phaseStatus === 'idle') {
          return { state: state, events: [] };
        }
        var cancelActualSec = Math.floor(elapsedMs / 1000);
        var cancelTaskSnap = extractTaskSnapshot(action);
        var cancelReason = sanitizeReason(action.reason, 'Cancelled');
        var cancelDayKey = formatDayKey(now);
        var pendingAfterCancel = applyPendingPresetPatch(state);
        var cancelEvents = [{
          type: 'session_logged',
          log: {
            phase: state.phase,
            plannedSeconds: basePlannedSec,
            actualSeconds: cancelActualSec,
            endedAtMs: now,
            dayKey: cancelDayKey,
            status: 'cancelled',
            countsAsPomodoro: false,
            taskTitle: cancelTaskSnap.taskTitle,
            taskTag: cancelTaskSnap.taskTag
          }
        }];
        if (state.phase === 'focus') {
          cancelEvents.push({
            type: 'interruption_logged',
            entry: {
              kind: 'cancel',
              phase: 'focus',
              reason: cancelReason,
              atMs: now,
              dayKey: cancelDayKey
            }
          });
        }

        return {
          state: cloneState(state, Object.assign({
            phaseStatus: 'idle',
            alarmActive: false,
            elapsedBeforePauseMs: 0,
            segmentStartedAtMs: null,
            targetEndMs: null,
            plannedOverrideMs: null,
            extraAddedMs: 0,
            redeemedDebtMs: 0,
            suggestedBreakMinutes: isBreakPhase(state.phase) ? null : state.suggestedBreakMinutes
          }, pendingAfterCancel)),
          events: cancelEvents
        };
      }

      case 'RESET_CYCLE': {
        if (isFocusLocked(state)) {
          return { state: state, events: [] };
        }
        return {
          state: cloneState(state, { completedFocusInCycle: 0 }),
          events: []
        };
      }

      case 'RESET_PHASE': {
        if (isFocusLocked(state)) {
          return { state: state, events: [] };
        }
        var pendingAfterReset = applyPendingPresetPatch(state);
        return {
          state: cloneState(state, Object.assign({
            phaseStatus: 'idle',
            alarmActive: false,
            elapsedBeforePauseMs: 0,
            segmentStartedAtMs: null,
            targetEndMs: null,
            plannedOverrideMs: null,
            extraAddedMs: 0,
            redeemedDebtMs: 0
          }, pendingAfterReset)),
          events: []
        };
      }

      case 'RESET_DAY': {
        return {
          state: cloneState(state, { breakDebtMinutes: 0 }),
          events: []
        };
      }

      default:
        return { state: state, events: [] };
    }
  }

  var api = {
    PRESETS: PRESETS,
    MAX_BREAK_DEBT_MIN: MAX_BREAK_DEBT_MIN,
    FLOWTIME_MIN_POMO_SEC: FLOWTIME_MIN_POMO_SEC,
    createInitialState: createInitialState,
    sanitizeState: sanitizeState,
    dispatch: dispatch,
    getSnapshot: getSnapshot,
    canDeleteTask: canDeleteTask,
    formatDayKey: formatDayKey
  };

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.TimerEngine = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
