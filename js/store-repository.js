/* Pomodo It — StoreRepository (T1 + T2 + T4)
 * Schema-versioned localStorage persistence with corruption-safe fallback.
 * Classic ordered IIFE attached to window.PomodoIt.StoreRepository.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'pomodo-it:v1';
  var SCHEMA_VERSION = 1;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function getLocalTodayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function isFiniteNumber(val) {
    return typeof val === 'number' && isFinite(val);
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

  function clampInt(val, min, max, fallback) {
    var num = parseFiniteNumber(val);
    if (!isFiniteNumber(num)) return fallback;
    var floored = Math.floor(num);
    if (floored < min) return min;
    if (floored > max) return max;
    return floored;
  }

  function clampFloat(val, min, max, fallback) {
    var num = parseFiniteNumber(val);
    if (!isFiniteNumber(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function resolveStorage(explicit) {
    if (explicit) return explicit;
    try {
      return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
    } catch (_err) {
      return null;
    }
  }

  function isPlainObject(val) {
    return Boolean(val && typeof val === 'object' && !Array.isArray(val));
  }

  var MAX_LOG_ENTRIES = 200;
  var MAX_SESSION_LOGS = 2000;
  var MAX_INTERRUPTION_LOGS = 500;

  function createDefaultReminders() {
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

  function sanitizeReminders(raw) {
    var d = createDefaultReminders();
    if (!isPlainObject(raw)) return d;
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

  function createDefaultSettings() {
    return {
      presetId: 'classic',
      customDurationsMin: { focus: 25, shortBreak: 5, longBreak: 15 },
      longBreakInterval: 4,
      goalMinutes: 120,
      hydrationTarget: 8,
      palette: 'crimson-dusk',
      chimeTone: 'bell',
      alarmVolume: 0.8,
      alarmFadeIn: true,
      alarmRepeat: true,
      vibrate: true,
      wakeLock: true,
      ambientKind: 'off',
      ambientVolume: 0.35,
      autoPauseAmbientOnBreak: true,
      focusBarMode: 'auto',
      reminders: createDefaultReminders()
    };
  }

  function sanitizeSettings(raw) {
    var defaults = createDefaultSettings();
    if (!isPlainObject(raw)) return defaults;

    var validPresets = { classic: true, deep: true, flowtime: true, custom: true };
    var presetId = typeof raw.presetId === 'string' && hasOwn(validPresets, raw.presetId)
      ? raw.presetId
      : defaults.presetId;
    var validBarModes = { auto: true, sticky: true };
    var focusBarMode = typeof raw.focusBarMode === 'string' && hasOwn(validBarModes, raw.focusBarMode)
      ? raw.focusBarMode
      : defaults.focusBarMode;

    var rawDur = isPlainObject(raw.customDurationsMin) ? raw.customDurationsMin : {};
    var customDurationsMin = {
      focus: clampInt(hasOwn(rawDur, 'focus') ? rawDur.focus : defaults.customDurationsMin.focus, 1, 180, 25),
      shortBreak: clampInt(hasOwn(rawDur, 'shortBreak') ? rawDur.shortBreak : defaults.customDurationsMin.shortBreak, 1, 60, 5),
      longBreak: clampInt(hasOwn(rawDur, 'longBreak') ? rawDur.longBreak : defaults.customDurationsMin.longBreak, 1, 120, 15)
    };

    var palette = typeof raw.palette === 'string' && raw.palette.trim() ? raw.palette.trim() : defaults.palette;
    var chimeTone = typeof raw.chimeTone === 'string' && raw.chimeTone.trim() ? raw.chimeTone.trim() : defaults.chimeTone;
    var ambientKind = typeof raw.ambientKind === 'string' && raw.ambientKind.trim() ? raw.ambientKind.trim() : defaults.ambientKind;

    return {
      presetId: presetId,
      customDurationsMin: customDurationsMin,
      longBreakInterval: clampInt(raw.longBreakInterval, 1, 24, defaults.longBreakInterval),
      goalMinutes: clampInt(raw.goalMinutes, 5, 1440, defaults.goalMinutes),
      hydrationTarget: clampInt(raw.hydrationTarget, 1, 32, defaults.hydrationTarget),
      palette: palette,
      chimeTone: chimeTone,
      alarmVolume: clampFloat(raw.alarmVolume, 0, 1, defaults.alarmVolume),
      alarmFadeIn: typeof raw.alarmFadeIn === 'boolean' ? raw.alarmFadeIn : defaults.alarmFadeIn,
      alarmRepeat: typeof raw.alarmRepeat === 'boolean' ? raw.alarmRepeat : defaults.alarmRepeat,
      vibrate: typeof raw.vibrate === 'boolean' ? raw.vibrate : defaults.vibrate,
      wakeLock: typeof raw.wakeLock === 'boolean' ? raw.wakeLock : defaults.wakeLock,
      ambientKind: ambientKind,
      ambientVolume: clampFloat(raw.ambientVolume, 0, 1, defaults.ambientVolume),
      autoPauseAmbientOnBreak: typeof raw.autoPauseAmbientOnBreak === 'boolean'
        ? raw.autoPauseAmbientOnBreak
        : defaults.autoPauseAmbientOnBreak,
      focusBarMode: focusBarMode,
      reminders: sanitizeReminders(raw.reminders)
    };
  }

  function sanitizeTasks(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var item = raw[i];
      if (!isPlainObject(item)) continue;
      if (typeof item.id !== 'string' || !item.id.trim()) continue;
      if (typeof item.title !== 'string' || !item.title.trim()) continue;
      out.push({
        id: item.id.trim(),
        title: item.title.trim(),
        tag: typeof item.tag === 'string' ? item.tag.trim() : '',
        estPomos: clampInt(item.estPomos, 1, 99, 1),
        actualPomos: clampInt(item.actualPomos, 0, 9999, 0),
        completed: Boolean(item.completed),
        createdAtMs: isFiniteNumber(item.createdAtMs) ? item.createdAtMs : 0
      });
    }
    return out;
  }

  function sanitizeHydration(raw, fallbackDayKey) {
    var key = fallbackDayKey || getLocalTodayKey();
    if (!isPlainObject(raw)) {
      return { dayKey: key, cups: 0 };
    }
    var dayKey = typeof raw.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dayKey)
      ? raw.dayKey
      : key;
    return {
      dayKey: dayKey,
      cups: clampInt(raw.cups, 0, 999, 0)
    };
  }

  function sanitizeActiveTaskId(raw) {
    if (typeof raw !== 'string') return null;
    var trimmed = raw.trim();
    return trimmed ? trimmed : null;
  }

  function sanitizeObjectArray(raw, maxLen) {
    if (!Array.isArray(raw)) return [];
    var filtered = raw.filter(isPlainObject);
    if (typeof maxLen === 'number' && maxLen > 0 && filtered.length > maxLen) {
      return filtered.slice(filtered.length - maxLen);
    }
    return filtered;
  }

  function createDefaultData(todayKey) {
    return {
      schemaVersion: SCHEMA_VERSION,
      settings: createDefaultSettings(),
      tasks: [],
      activeTaskId: null,
      hydration: { dayKey: todayKey || getLocalTodayKey(), cups: 0 },
      hydrationLogs: [],
      wellnessLogs: [],
      interruptionLogs: [],
      timer: null,
      sessionLogs: [],
      promptState: null
    };
  }

  function normalizeData(parsed, fallbackDayKey) {
    var key = fallbackDayKey || getLocalTodayKey();
    if (!isPlainObject(parsed)) return createDefaultData(key);
    return {
      schemaVersion: SCHEMA_VERSION,
      settings: sanitizeSettings(parsed.settings),
      tasks: sanitizeTasks(parsed.tasks),
      activeTaskId: sanitizeActiveTaskId(parsed.activeTaskId),
      hydration: sanitizeHydration(parsed.hydration, key),
      hydrationLogs: sanitizeObjectArray(parsed.hydrationLogs, MAX_LOG_ENTRIES),
      wellnessLogs: sanitizeObjectArray(parsed.wellnessLogs, MAX_LOG_ENTRIES),
      interruptionLogs: sanitizeObjectArray(parsed.interruptionLogs, MAX_INTERRUPTION_LOGS),
      timer: isPlainObject(parsed.timer) ? parsed.timer : null,
      sessionLogs: sanitizeObjectArray(parsed.sessionLogs, MAX_SESSION_LOGS),
      promptState: isPlainObject(parsed.promptState) ? parsed.promptState : null
    };
  }

  function load(explicitStorage) {
    var storage = resolveStorage(explicitStorage);
    if (!storage) return createDefaultData();

    try {
      var raw = storage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultData();
      var parsed = JSON.parse(raw);
      if (!isPlainObject(parsed) || parsed.schemaVersion !== SCHEMA_VERSION) {
        return createDefaultData();
      }
      return normalizeData(parsed, getLocalTodayKey());
    } catch (_err) {
      return createDefaultData();
    }
  }

  function save(data, explicitStorage) {
    var storage = resolveStorage(explicitStorage);
    if (!storage || !isPlainObject(data)) return false;

    try {
      var payload = normalizeData(data, getLocalTodayKey());
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function resetDayIfNeeded(data, todayKey) {
    var targetDay = typeof todayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayKey)
      ? todayKey
      : getLocalTodayKey();
    var normalized = normalizeData(data, targetDay);
    if (normalized.hydration.dayKey === targetDay) {
      return { data: normalized, changed: false, dayChanged: false };
    }

    var nextTimer = normalized.timer
      ? Object.assign({}, normalized.timer, { breakDebtMinutes: 0 })
      : null;

    var updated = Object.assign({}, normalized, {
      hydration: { dayKey: targetDay, cups: 0 },
      timer: nextTimer
    });

    return { data: updated, changed: true, dayChanged: true };
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    createDefaultSettings: createDefaultSettings,
    createDefaultData: createDefaultData,
    load: load,
    save: save,
    resetDayIfNeeded: resetDayIfNeeded
  };

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.StoreRepository = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
