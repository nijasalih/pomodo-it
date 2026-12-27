/* Pomodo It — AnalyticsAggregator (T6)
 * Pure DOM-free read-model derivation from Session Logs & Interruption Logs.
 * Classic ordered IIFE attached to window.PomodoIt.AnalyticsAggregator.
 */
(function (root) {
  'use strict';

  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var HEATMAP_DAYS = 70; // 10 weeks

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatDayKey(timestampMs) {
    var d = new Date(timestampMs);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDayKey(dayKey) {
    if (typeof dayKey !== 'string') return null;
    var parts = dayKey.split('-');
    if (parts.length !== 3) return null;
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return null;
    return new Date(y, m - 1, d);
  }

  function shiftDayKey(dayKey, deltaDays) {
    var base = parseDayKey(dayKey);
    if (!base) return formatDayKey(Date.now());
    var next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
    return formatDayKey(next.getTime());
  }

  function heatLevel(focusSeconds) {
    if (focusSeconds <= 0) return 0;
    var mins = focusSeconds / 60;
    if (mins < 30) return 1;
    if (mins < 60) return 2;
    if (mins < 120) return 3;
    return 4;
  }

  function safeSeconds(val) {
    return typeof val === 'number' && isFinite(val) && val > 0 ? Math.floor(val) : 0;
  }

  function computeStreaks(qualifyingSet, todayKey) {
    var keys = Object.keys(qualifyingSet).sort();
    var best = 0;
    var run = 0;
    var prevKey = null;

    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (prevKey !== null && shiftDayKey(prevKey, 1) === k) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > best) best = run;
      prevKey = k;
    }

    var current = 0;
    var cursor = null;
    if (qualifyingSet[todayKey]) {
      cursor = todayKey;
    } else {
      var yesterday = shiftDayKey(todayKey, -1);
      if (qualifyingSet[yesterday]) {
        cursor = yesterday;
      }
    }
    while (cursor && qualifyingSet[cursor]) {
      current += 1;
      cursor = shiftDayKey(cursor, -1);
    }

    return { currentStreak: current, bestStreak: best };
  }

  function computeWellnessSummary(hydrationLogs, wellnessLogs, effectiveToday) {
    var hLogs = Array.isArray(hydrationLogs) ? hydrationLogs : [];
    var wLogs = Array.isArray(wellnessLogs) ? wellnessLogs : [];
    var todayHydrationYes = 0;
    var todayHydrationSnoozed = 0;
    var todayHydrationSkipped = 0;
    var lastHydrationAtMs = null;
    var todayEyeRests = 0;
    var todayStretches = 0;
    var todayBreathings = 0;

    for (var i = 0; i < hLogs.length; i++) {
      var h = hLogs[i];
      if (!h || typeof h !== 'object') continue;
      var hKey = typeof h.dayKey === 'string' && parseDayKey(h.dayKey)
        ? h.dayKey
        : (typeof h.atMs === 'number' && isFinite(h.atMs) ? formatDayKey(h.atMs) : null);
      if (hKey !== effectiveToday) continue;
      if (h.response === 'yes') {
        todayHydrationYes += 1;
        if (typeof h.atMs === 'number' && isFinite(h.atMs)) {
          if (lastHydrationAtMs === null || h.atMs > lastHydrationAtMs) lastHydrationAtMs = h.atMs;
        }
      } else if (h.response === 'snooze') {
        todayHydrationSnoozed += 1;
      } else if (h.response === 'skip') {
        todayHydrationSkipped += 1;
      }
    }

    for (var j = 0; j < wLogs.length; j++) {
      var w = wLogs[j];
      if (!w || typeof w !== 'object') continue;
      var wKey = typeof w.dayKey === 'string' && parseDayKey(w.dayKey)
        ? w.dayKey
        : (typeof w.atMs === 'number' && isFinite(w.atMs) ? formatDayKey(w.atMs) : null);
      if (wKey !== effectiveToday || w.response !== 'done') continue;
      if (w.kind === 'eye_rest') todayEyeRests += 1;
      else if (w.kind === 'stretch') todayStretches += 1;
      else if (w.kind === 'breathing') todayBreathings += 1;
    }

    var recentHydrationLogs = hLogs
      .filter(function (x) { return x && typeof x === 'object'; })
      .slice()
      .sort(function (a, b) { return (b.atMs || 0) - (a.atMs || 0); })
      .slice(0, 10);

    var recentWellnessLogs = wLogs
      .filter(function (x) { return x && typeof x === 'object'; })
      .slice()
      .sort(function (a, b) { return (b.atMs || 0) - (a.atMs || 0); })
      .slice(0, 10);

    return {
      todayHydrationYes: todayHydrationYes,
      todayHydrationSnoozed: todayHydrationSnoozed,
      todayHydrationSkipped: todayHydrationSkipped,
      lastHydrationAtMs: lastHydrationAtMs,
      todayEyeRests: todayEyeRests,
      todayStretches: todayStretches,
      todayBreathings: todayBreathings,
      recentHydrationLogs: recentHydrationLogs,
      recentWellnessLogs: recentWellnessLogs
    };
  }

  function computeSummary(sessionLogs, interruptionLogs, goalMinutes, todayKey, hydrationLogs, wellnessLogs) {
    var sessions = Array.isArray(sessionLogs) ? sessionLogs : [];
    var interruptions = Array.isArray(interruptionLogs) ? interruptionLogs : [];
    var effectiveToday = typeof todayKey === 'string' && parseDayKey(todayKey)
      ? todayKey
      : formatDayKey(Date.now());
    var safeGoalMin = typeof goalMinutes === 'number' && isFinite(goalMinutes) && goalMinutes > 0
      ? goalMinutes
      : 120;
    var goalSeconds = Math.max(60, Math.round(safeGoalMin * 60));

    var todayFocusSeconds = 0;
    var todayBreakSeconds = 0;
    var todayPomodoros = 0;
    var todayInterruptions = 0;

    var byDayFocusSec = {};
    var byDayPomos = {};
    var qualifyingDays = {};
    var tagBuckets = {};
    var totalFocusSecondsAll = 0;

    for (var i = 0; i < sessions.length; i++) {
      var entry = sessions[i];
      if (!entry || typeof entry !== 'object') continue;
      var dayKey = typeof entry.dayKey === 'string' && parseDayKey(entry.dayKey)
        ? entry.dayKey
        : (typeof entry.endedAtMs === 'number' && isFinite(entry.endedAtMs) ? formatDayKey(entry.endedAtMs) : null);
      if (!dayKey) continue;

      var sec = safeSeconds(entry.actualSeconds);
      var isFocus = entry.phase === 'focus';
      var isBreak = entry.phase === 'shortBreak' || entry.phase === 'longBreak';
      var isCompletedPomo = isFocus && entry.status === 'completed' && entry.countsAsPomodoro === true;

      if (dayKey === effectiveToday) {
        if (isFocus) todayFocusSeconds += sec;
        if (isBreak) todayBreakSeconds += sec;
        if (isCompletedPomo) todayPomodoros += 1;
      }

      if (isFocus) {
        byDayFocusSec[dayKey] = (byDayFocusSec[dayKey] || 0) + sec;
        totalFocusSecondsAll += sec;
        if (sec > 0 || isCompletedPomo) {
          var tag = typeof entry.taskTag === 'string' && entry.taskTag.trim()
            ? entry.taskTag.trim()
            : 'Untagged';
          if (!tagBuckets[tag]) {
            tagBuckets[tag] = { tag: tag, seconds: 0, pomodoros: 0 };
          }
          tagBuckets[tag].seconds += sec;
          if (isCompletedPomo) tagBuckets[tag].pomodoros += 1;
        }
      }

      if (isCompletedPomo) {
        byDayPomos[dayKey] = (byDayPomos[dayKey] || 0) + 1;
        qualifyingDays[dayKey] = true;
      }
    }

    for (var j = 0; j < interruptions.length; j++) {
      var intr = interruptions[j];
      if (!intr || typeof intr !== 'object') continue;
      var iKey = typeof intr.dayKey === 'string' && parseDayKey(intr.dayKey)
        ? intr.dayKey
        : (typeof intr.atMs === 'number' && isFinite(intr.atMs) ? formatDayKey(intr.atMs) : null);
      if (iKey === effectiveToday) todayInterruptions += 1;
    }

    var streaks = computeStreaks(qualifyingDays, effectiveToday);

    var weekly = [];
    var weeklyMaxSec = 1;
    for (var w = 6; w >= 0; w--) {
      var wk = shiftDayKey(effectiveToday, -w);
      var wDate = parseDayKey(wk);
      var wSec = byDayFocusSec[wk] || 0;
      if (wSec > weeklyMaxSec) weeklyMaxSec = wSec;
      weekly.push({
        dayKey: wk,
        label: wDate ? DAY_NAMES[wDate.getDay()] : wk.slice(5),
        focusSeconds: wSec,
        focusMinutes: Math.floor(wSec / 60),
        pomodoros: byDayPomos[wk] || 0,
        isToday: wk === effectiveToday
      });
    }

    var heatmap = [];
    for (var h = HEATMAP_DAYS - 1; h >= 0; h--) {
      var hk = shiftDayKey(effectiveToday, -h);
      var hSec = byDayFocusSec[hk] || 0;
      heatmap.push({
        dayKey: hk,
        focusSeconds: hSec,
        focusMinutes: Math.floor(hSec / 60),
        pomodoros: byDayPomos[hk] || 0,
        level: heatLevel(hSec),
        isToday: hk === effectiveToday
      });
    }

    var tags = Object.keys(tagBuckets).map(function (k) {
      var b = tagBuckets[k];
      return {
        tag: b.tag,
        seconds: b.seconds,
        minutes: Math.floor(b.seconds / 60),
        pomodoros: b.pomodoros,
        sharePct: totalFocusSecondsAll > 0 ? Math.round((b.seconds / totalFocusSecondsAll) * 100) : 0
      };
    }).sort(function (a, b) {
      if (b.seconds !== a.seconds) return b.seconds - a.seconds;
      return a.tag.localeCompare(b.tag);
    });

    var recentSessions = sessions
      .filter(function (s) { return s && typeof s === 'object'; })
      .slice()
      .sort(function (a, b) { return (b.endedAtMs || 0) - (a.endedAtMs || 0); })
      .slice(0, 15);

    var recentInterruptions = interruptions
      .filter(function (x) { return x && typeof x === 'object'; })
      .slice()
      .sort(function (a, b) { return (b.atMs || 0) - (a.atMs || 0); })
      .slice(0, 12);

    var goalMet = todayFocusSeconds >= goalSeconds;
    var goalPct = goalMet
      ? 100
      : Math.min(99, Math.floor((todayFocusSeconds / goalSeconds) * 100));

    var wellness = computeWellnessSummary(hydrationLogs, wellnessLogs, effectiveToday);

    return {
      todayKey: effectiveToday,
      goalMinutes: safeGoalMin,
      goalSeconds: goalSeconds,
      goalMet: goalMet,
      goalPct: goalPct,
      todayFocusSeconds: todayFocusSeconds,
      todayFocusMinutes: Math.floor(todayFocusSeconds / 60),
      todayBreakSeconds: todayBreakSeconds,
      todayBreakMinutes: Math.floor(todayBreakSeconds / 60),
      todayPomodoros: todayPomodoros,
      todayInterruptions: todayInterruptions,
      currentStreak: streaks.currentStreak,
      bestStreak: streaks.bestStreak,
      weekly: weekly,
      weeklyMaxSec: weeklyMaxSec,
      heatmap: heatmap,
      tags: tags,
      recentSessions: recentSessions,
      recentInterruptions: recentInterruptions,
      wellness: wellness
    };
  }

  var api = {
    formatDayKey: formatDayKey,
    shiftDayKey: shiftDayKey,
    computeSummary: computeSummary
  };

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.AnalyticsAggregator = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
