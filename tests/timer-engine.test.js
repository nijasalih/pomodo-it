/* Zero-dependency behavioral tests for T1 + T2 + T4: TimerEngine + StoreRepository.
 * Run in Node (`node pomodo-it/tests/timer-engine.test.js`) or in any browser
 * via `pomodo-it/tests/test-runner.html`.
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  var TimerEngine = isNode
    ? require('../js/timer-engine.js')
    : root.PomodoIt.TimerEngine;
  var StoreRepository = isNode
    ? require('../js/store-repository.js')
    : root.PomodoIt.StoreRepository;

  var MIN = 60 * 1000;
  var SEC = 1000;

  function assert(cond, msg) {
    if (!cond) throw new Error('Assertion failed: ' + msg);
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  function makeMemoryStorage(initial) {
    var map = initial ? Object.assign({}, initial) : {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem: function (k, v) { map[k] = String(v); },
      removeItem: function (k) { delete map[k]; }
    };
  }

  function makeBrokenStorage() {
    return {
      getItem: function () { throw new Error('SecurityError'); },
      setItem: function () { throw new Error('QuotaExceededError'); },
      removeItem: function () { throw new Error('SecurityError'); }
    };
  }

  var tests = [];
  function test(name, fn) {
    tests.push({ name: name, fn: fn });
  }

  // ===== T1 Core Tests =====

  test('initial state uses Classic 25/5/15 and idle focus', function () {
    var state = TimerEngine.createInitialState();
    var snap = TimerEngine.getSnapshot(state, 1000000);
    assertEq(snap.phase, 'focus', 'phase');
    assertEq(snap.phaseStatus, 'idle', 'phaseStatus');
    assertEq(snap.presetId, 'classic', 'presetId');
    assertEq(snap.pendingPresetId, null, 'pendingPresetId');
    assertEq(snap.isFlowtimeFocus, false, 'isFlowtimeFocus');
    assertEq(snap.plannedSeconds, 25 * 60, 'plannedSeconds');
    assertEq(snap.remainingSeconds, 25 * 60, 'remainingSeconds');
    assertEq(snap.elapsedSeconds, 0, 'elapsedSeconds');
    assertEq(snap.overtimeSeconds, 0, 'overtimeSeconds');
    assertEq(snap.alarmActive, false, 'alarmActive');
    assertEq(snap.breakDebtMinutes, 0, 'breakDebtMinutes');
    assertEq(snap.strictMode, false, 'strictMode');
    assertEq(snap.activeTaskId, null, 'activeTaskId');
    assertEq(snap.canToggleStrict, true, 'canToggleStrict');
    assertEq(snap.canExtend, false, 'canExtend');
    assertEq(snap.canPause, false, 'canPause');
    assertEq(snap.canSwitchTask, true, 'canSwitchTask');
    assertEq(snap.canResetCycle, true, 'canResetCycle');
    assertEq(snap.canRedeemDebt, false, 'canRedeemDebt');
    assertEq(snap.completedFocusInCycle, 0, 'completedFocusInCycle');
    assertEq(snap.longBreakInterval, 4, 'longBreakInterval');
  });

  test('pause and resume excludes paused time from elapsed and actualSeconds', function () {
    var t0 = new Date(2026, 11, 26, 10, 0, 0).getTime();
    var s = TimerEngine.createInitialState();

    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    // Focus for 10 min, then pause
    s = TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + 10 * MIN).state;
    assertEq(s.phaseStatus, 'paused', 'paused status');

    // Stay paused for 10 min — must NOT count
    var pausedSnap = TimerEngine.getSnapshot(s, t0 + 20 * MIN);
    assertEq(pausedSnap.elapsedSeconds, 10 * 60, 'elapsed unchanged while paused');
    assertEq(pausedSnap.remainingSeconds, 15 * 60, 'remaining unchanged while paused');

    // Resume at t+20m; finish 15m later at t+35m, linger 2m in overtime (t+37m)
    s = TimerEngine.dispatch(s, { type: 'RESUME' }, t0 + 20 * MIN).state;
    var tickRes = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 37 * MIN);
    s = tickRes.state;
    assertEq(s.phaseStatus, 'awaiting_start', 'enters awaiting_start');
    assertEq(s.alarmActive, true, 'alarmActive on completion');

    var overSnap = TimerEngine.getSnapshot(s, t0 + 37 * MIN);
    assertEq(overSnap.remainingSeconds, 0, 'remaining clamped to 0');
    assertEq(overSnap.overtimeSeconds, 2 * 60, 'overtime is 2 min');
    assertEq(overSnap.elapsedSeconds, 27 * 60, 'total elapsed excludes 10m pause');

    var adv = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 37 * MIN);
    assertEq(adv.events.length, 1, 'emits one session_logged event');
    var log = adv.events[0].log;
    assertEq(log.phase, 'focus', 'logged phase');
    assertEq(log.plannedSeconds, 25 * 60, 'plannedSeconds');
    assertEq(log.actualSeconds, 27 * 60, 'actualSeconds excludes pause, includes overtime');
    assertEq(log.status, 'completed', 'status');
    assertEq(log.countsAsPomodoro, true, 'countsAsPomodoro');
    assertEq(log.dayKey, '2026-12-26', 'local YYYY-MM-DD dayKey');
    assertEq(adv.state.phase, 'shortBreak', 'advances to shortBreak');
    assertEq(adv.state.phaseStatus, 'running', 'starts shortBreak immediately');
    assertEq(adv.state.alarmActive, false, 'alarm cleared');
  });

  test('DISMISS silences alarm while staying in awaiting_start and continuing overtime', function () {
    var t0 = new Date(2026, 11, 26, 14, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    s = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 26 * MIN).state;
    assertEq(s.phaseStatus, 'awaiting_start', 'awaiting_start');
    assertEq(s.alarmActive, true, 'alarm ringing');

    s = TimerEngine.dispatch(s, { type: 'DISMISS' }, t0 + 26 * MIN + 10 * SEC).state;
    assertEq(s.phaseStatus, 'awaiting_start', 'remains awaiting_start after dismiss');
    assertEq(s.alarmActive, false, 'alarm silenced');

    var laterSnap = TimerEngine.getSnapshot(s, t0 + 28 * MIN);
    assertEq(laterSnap.overtimeSeconds, 3 * 60, 'overtime keeps counting after dismiss');
  });

  test('background sleep jump never auto-advances past awaiting_start', function () {
    var t0 = new Date(2026, 11, 26, 9, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    var res = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 40 * MIN);
    assertEq(res.state.phase, 'focus', 'stays on focus');
    assertEq(res.state.phaseStatus, 'awaiting_start', 'never auto-advances');
    var snap = TimerEngine.getSnapshot(res.state, t0 + 40 * MIN);
    assertEq(snap.overtimeSeconds, 15 * 60, 'exact 15m overtime after sleep');
  });

  test('ADVANCE directly from overdue running finalizes without prior TICK', function () {
    var t0 = new Date(2026, 11, 26, 11, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    var res = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 25 * MIN + 30 * SEC);
    assertEq(res.events.length, 1, 'logs completed focus');
    assertEq(res.events[0].log.actualSeconds, 25 * 60 + 30, 'exact seconds including overtime');
    assertEq(res.state.phase, 'shortBreak', 'moves to shortBreak');
  });

  test('4th completed focus triggers longBreak and completing longBreak resets cycle', function () {
    var t = new Date(2026, 11, 26, 8, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t).state;

    for (var i = 1; i <= 3; i++) {
      var advFocus = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t + 25 * MIN);
      t += 25 * MIN;
      s = advFocus.state;
      assertEq(s.phase, 'shortBreak', 'cycle ' + i + ' enters shortBreak');
      assertEq(s.completedFocusInCycle, i, 'cycle count ' + i);
      var advBreak = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t + 5 * MIN);
      t += 5 * MIN;
      s = advBreak.state;
      assertEq(s.phase, 'focus', 'back to focus after shortBreak ' + i);
    }

    var fourth = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t + 25 * MIN);
    t += 25 * MIN;
    s = fourth.state;
    assertEq(s.phase, 'longBreak', '4th focus earns longBreak');
    assertEq(s.completedFocusInCycle, 4, 'shows 4/4 during longBreak');

    var afterLong = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t + 15 * MIN);
    assertEq(afterLong.state.phase, 'focus', 'longBreak returns to focus');
    assertEq(afterLong.state.completedFocusInCycle, 0, 'cycle resets after longBreak');
  });

  test('backward clock skew never yields negative elapsed time', function () {
    var t0 = new Date(2026, 11, 26, 12, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    var snap = TimerEngine.getSnapshot(s, t0 - 5000);
    assertEq(snap.elapsedSeconds, 0, 'elapsed clamped at 0');
    assertEq(snap.remainingSeconds, 25 * 60, 'remaining stays planned');
  });

  test('RESET_PHASE resets active phase to idle without wiping cycle count', function () {
    var t0 = new Date(2026, 11, 26, 13, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    s = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 25 * MIN).state;
    assertEq(s.completedFocusInCycle, 1, 'cycle count is 1');
    s = TimerEngine.dispatch(s, { type: 'RESET_PHASE' }, t0 + 26 * MIN).state;
    assertEq(s.phaseStatus, 'idle', 'phase reset to idle');
    assertEq(s.elapsedBeforePauseMs, 0, 'elapsed cleared');
    assertEq(s.completedFocusInCycle, 1, 'cycle count preserved');
  });

  test('formatDayKey uses local calendar date', function () {
    var localMidnight = new Date(2026, 0, 5, 0, 30, 0).getTime();
    assertEq(TimerEngine.formatDayKey(localMidnight), '2026-01-05', 'local padding YYYY-MM-DD');
  });

  test('StoreRepository round-trips data and safely recovers from empty/corrupted/throwing storage', function () {
    var empty = StoreRepository.load(makeMemoryStorage());
    assertEq(empty.schemaVersion, 1, 'default schemaVersion');
    assertEq(empty.sessionLogs.length, 0, 'default empty logs');

    var storage = makeMemoryStorage();
    var sample = {
      schemaVersion: 1,
      timer: TimerEngine.createInitialState(),
      sessionLogs: [{ phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: true }]
    };
    StoreRepository.save(sample, storage);
    var loaded = StoreRepository.load(storage);
    assertEq(loaded.sessionLogs.length, 1, 'round-trip log count');
    assertEq(loaded.sessionLogs[0].actualSeconds, 1500, 'round-trip actualSeconds');

    var corrupt = StoreRepository.load(makeMemoryStorage({ 'pomodo-it:v1': '{not-json' }));
    assertEq(corrupt.schemaVersion, 1, 'corrupt JSON falls back cleanly');
    assertEq(corrupt.sessionLogs.length, 0, 'corrupt JSON resets logs');

    var wrongVersion = StoreRepository.load(makeMemoryStorage({ 'pomodo-it:v1': JSON.stringify({ schemaVersion: 99, sessionLogs: [1] }) }));
    assertEq(wrongVersion.schemaVersion, 1, 'unknown schema falls back cleanly');

    var malformed = StoreRepository.load(makeMemoryStorage({
      'pomodo-it:v1': JSON.stringify({ schemaVersion: 1, timer: 'bad', sessionLogs: [null, 'oops', { phase: 'focus', actualSeconds: 10 }] })
    }));
    assertEq(malformed.timer, null, 'non-object timer normalized to null');
    assertEq(malformed.sessionLogs.length, 1, 'filters corrupt non-object sessionLogs');

    var broken = StoreRepository.load(makeBrokenStorage());
    assertEq(broken.schemaVersion, 1, 'throwing getItem falls back cleanly');
    assertEq(StoreRepository.save(sample, makeBrokenStorage()), false, 'save returns false on throwing storage');
    assertEq(StoreRepository.save(sample, null), false, 'save returns false when storage missing');
  });

  test('sanitizeState defends against prototype keys, Infinity, and missing segmentStartedAtMs', function () {
    assertEq(TimerEngine.sanitizeState(null).phase, 'focus', 'null falls back to focus');
    var proto = TimerEngine.sanitizeState({ phase: 'toString', phaseStatus: 'constructor', presetId: 'valueOf' });
    assertEq(proto.phase, 'focus', 'prototype phase rejected');
    assertEq(proto.phaseStatus, 'idle', 'prototype status rejected');
    assertEq(proto.presetId, 'classic', 'prototype presetId rejected');

    var inf = TimerEngine.sanitizeState({ longBreakInterval: Infinity, completedFocusInCycle: Infinity, elapsedBeforePauseMs: -50 });
    assertEq(inf.longBreakInterval, 4, 'Infinity interval rejected');
    assertEq(inf.completedFocusInCycle, 0, 'Infinity cycle rejected');
    assertEq(inf.elapsedBeforePauseMs, 0, 'negative elapsed clamped');

    var frozen = TimerEngine.sanitizeState({ phaseStatus: 'running', segmentStartedAtMs: null, elapsedBeforePauseMs: 5000, alarmActive: true });
    assertEq(frozen.phaseStatus, 'idle', 'running without segmentStartedAtMs resets to idle');
    assertEq(frozen.elapsedBeforePauseMs, 0, 'elapsed reset with normalized idle');
    assertEq(frozen.alarmActive, false, 'alarm cleared on normalized idle');

    var frozenAwait = TimerEngine.sanitizeState({ phaseStatus: 'awaiting_start', segmentStartedAtMs: NaN, alarmActive: true });
    assertEq(frozenAwait.phaseStatus, 'idle', 'awaiting_start with NaN anchor resets to idle');
    assertEq(frozenAwait.alarmActive, false, 'alarm cleared');
  });

  test('multiple pause/resume cycles accumulate elapsedBeforePauseMs accurately', function () {
    var t0 = new Date(2026, 11, 26, 10, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    s = TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + 5 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'RESUME' }, t0 + 10 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + 17 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'RESUME' }, t0 + 30 * MIN).state;
    var adv = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 44 * MIN);
    assertEq(adv.events.length, 1, 'completes after 5 + 7 + 14 = 26m');
    assertEq(adv.events[0].log.actualSeconds, 26 * 60, 'exact focused seconds excluding both pauses');
  });

  test('PAUSE when overdue transitions to awaiting_start and emits phase_completed', function () {
    var t0 = new Date(2026, 11, 26, 15, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    var res = TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + 25 * MIN + 10 * SEC);
    assertEq(res.state.phaseStatus, 'awaiting_start', 'overdue PAUSE enters awaiting_start');
    assertEq(res.state.alarmActive, true, 'alarmActive set');
    assertEq(res.events.length, 1, 'emits phase_completed');
    assertEq(res.events[0].type, 'phase_completed', 'event type');
  });

  test('no-op guarded transitions and DISMISS emit zero events', function () {
    var t0 = new Date(2026, 11, 26, 16, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    assertEq(TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0).state, s, 'ADVANCE ignored while idle');
    assertEq(TimerEngine.dispatch(s, { type: 'PAUSE' }, t0).state, s, 'PAUSE ignored while idle');
    assertEq(TimerEngine.dispatch(s, { type: 'RESUME' }, t0).state, s, 'RESUME ignored while idle');
    assertEq(TimerEngine.dispatch(s, { type: 'DISMISS' }, t0).state, s, 'DISMISS ignored while idle');
    assertEq(TimerEngine.dispatch(s, null, t0).state, s, 'null action ignored');

    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    assertEq(TimerEngine.dispatch(s, { type: 'START' }, t0 + 1000).state, s, 'START ignored while running');
    assertEq(TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 5 * MIN).state, s, 'ADVANCE ignored before 00:00');
    assertEq(TimerEngine.dispatch(s, { type: 'RESUME' }, t0 + 5 * MIN).state, s, 'RESUME ignored while running');

    s = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 25 * MIN).state;
    var dis = TimerEngine.dispatch(s, { type: 'DISMISS' }, t0 + 25 * MIN + 1000);
    assertEq(dis.events.length, 0, 'DISMISS emits zero events');
    assertEq(TimerEngine.dispatch(dis.state, { type: 'DISMISS' }, t0 + 25 * MIN + 2000).state, dis.state, 'second DISMISS is no-op');
  });

  test('break session logs use countsAsPomodoro false and credit finalization dayKey across midnight', function () {
    var t0 = new Date(2026, 11, 26, 23, 50, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    var focusDone = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 25 * MIN);
    assertEq(focusDone.events[0].log.dayKey, '2026-12-27', 'midnight rollover credits finalization day');

    var breakDone = TimerEngine.dispatch(focusDone.state, { type: 'ADVANCE' }, t0 + 30 * MIN);
    assertEq(breakDone.events[0].log.phase, 'shortBreak', 'logged shortBreak');
    assertEq(breakDone.events[0].log.plannedSeconds, 5 * 60, 'plannedSeconds for shortBreak');
    assertEq(breakDone.events[0].log.actualSeconds, 5 * 60, 'actualSeconds for shortBreak');
    assertEq(breakDone.events[0].log.countsAsPomodoro, false, 'break never counts as pomodoro');
  });

  test('getSnapshot progress boundaries and reload catch-up via StoreRepository', function () {
    var t0 = new Date(2026, 11, 26, 7, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    assertEq(TimerEngine.getSnapshot(s, t0).progress, 0, 'progress 0 while idle');

    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    assertEq(TimerEngine.getSnapshot(s, t0 + 12.5 * MIN).progress, 0.5, 'progress 0.5 halfway');
    assertEq(TimerEngine.getSnapshot(s, t0 + 25 * MIN - 1).remainingSeconds, 1, '1s left at plannedMs - 1');
    assertEq(TimerEngine.getSnapshot(s, t0 + 25 * MIN).remainingSeconds, 0, '0s left at plannedMs');
    assertEq(TimerEngine.getSnapshot(s, t0 + 30 * MIN).progress, 1, 'progress clamped to 1 in overtime');

    var storage = makeMemoryStorage();
    StoreRepository.save({ schemaVersion: 1, timer: s, sessionLogs: [] }, storage);
    var reloaded = TimerEngine.sanitizeState(StoreRepository.load(storage).timer);
    var caughtUp = TimerEngine.dispatch(reloaded, { type: 'TICK' }, t0 + 28 * MIN);
    assertEq(caughtUp.state.phaseStatus, 'awaiting_start', 'reload catch-up enters awaiting_start');
    assertEq(TimerEngine.getSnapshot(caughtUp.state, t0 + 28 * MIN).overtimeSeconds, 3 * 60, 'reload preserves exact overtime');
  });

  // ===== T2 Presets, Flowtime, Extend, Break Debt, Reset Cycle =====

  test('preset switching while idle updates immediately for deep and clamped custom presets', function () {
    var t0 = 1700000000000;
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'SET_PRESET', presetId: 'deep' }, t0).state;
    assertEq(s.presetId, 'deep', 'presetId is deep');
    assertEq(TimerEngine.getSnapshot(s, t0).plannedSeconds, 50 * 60, 'deep focus 50m');
    assertEq(s.durationsSec.shortBreak, 10 * 60, 'deep shortBreak 10m');
    assertEq(s.durationsSec.longBreak, 20 * 60, 'deep longBreak 20m');

    s = TimerEngine.dispatch(s, {
      type: 'SET_PRESET',
      presetId: 'custom',
      durationsMin: { focus: 40, shortBreak: 8, longBreak: 22 },
      longBreakInterval: 3
    }, t0).state;
    assertEq(s.presetId, 'custom', 'presetId is custom');
    assertEq(s.durationsSec.focus, 40 * 60, 'custom focus 40m');
    assertEq(s.durationsSec.shortBreak, 8 * 60, 'custom shortBreak 8m');
    assertEq(s.durationsSec.longBreak, 22 * 60, 'custom longBreak 22m');
    assertEq(s.longBreakInterval, 3, 'custom longBreakInterval 3');

    // Clamping extremes
    s = TimerEngine.dispatch(s, {
      type: 'SET_PRESET',
      presetId: 'custom',
      durationsMin: { focus: 999, shortBreak: -5, longBreak: null },
      longBreakInterval: 50
    }, t0).state;
    assertEq(s.durationsSec.focus, 180 * 60, 'focus clamped max 180m');
    assertEq(s.durationsSec.shortBreak, 60, 'shortBreak clamped min 1m');
    assertEq(s.durationsSec.longBreak, 22 * 60, 'null longBreak falls back to previous');
    assertEq(s.longBreakInterval, 24, 'interval clamped max 24');
  });

  test('preset switching while non-idle applies to upcoming phases only', function () {
    var t0 = new Date(2026, 11, 26, 10, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    // Switch to deep while running classic
    s = TimerEngine.dispatch(s, { type: 'SET_PRESET', presetId: 'deep' }, t0 + 5 * MIN).state;
    assertEq(s.presetId, 'classic', 'active preset stays classic');
    assertEq(s.pendingPresetId, 'deep', 'deep queued as pending');
    assertEq(TimerEngine.getSnapshot(s, t0 + 5 * MIN).plannedSeconds, 25 * 60, 'active plannedSeconds unchanged');
    assertEq(TimerEngine.getSnapshot(s, t0 + 5 * MIN).remainingSeconds, 20 * MIN / SEC, 'active remaining unchanged');

    // Switch back to classic clears pending
    s = TimerEngine.dispatch(s, { type: 'SET_PRESET', presetId: 'classic' }, t0 + 6 * MIN).state;
    assertEq(s.pendingPresetId, null, 'switching back to active preset clears pending');

    // Pause and switch to deep -> still deferred
    s = TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + 10 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'SET_PRESET', presetId: 'deep' }, t0 + 11 * MIN).state;
    assertEq(s.presetId, 'classic', 'still classic while paused');
    assertEq(s.pendingPresetId, 'deep', 'deep pending while paused');

    // Resume, hit awaiting_start, change pending to custom 30/7/14
    s = TimerEngine.dispatch(s, { type: 'RESUME' }, t0 + 12 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 27 * MIN).state;
    s = TimerEngine.dispatch(s, {
      type: 'SET_PRESET',
      presetId: 'custom',
      durationsMin: { focus: 30, shortBreak: 7, longBreak: 14 },
      longBreakInterval: 2
    }, t0 + 28 * MIN).state;
    assertEq(s.presetId, 'classic', 'still classic in awaiting_start');
    assertEq(s.pendingPresetId, 'custom', 'latest pending wins');

    // Advance applies custom to upcoming shortBreak while logging classic 25m plannedSeconds
    var adv = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 28 * MIN);
    assertEq(adv.events[0].log.plannedSeconds, 25 * 60, 'completed session keeps classic plannedSeconds');
    assertEq(adv.events[0].log.actualSeconds, 26 * 60, 'exact actualSeconds');
    assertEq(adv.state.presetId, 'custom', 'pending preset applied on advance');
    assertEq(adv.state.pendingPresetId, null, 'pending cleared');
    assertEq(adv.state.phase, 'shortBreak', 'entered shortBreak');
    assertEq(TimerEngine.getSnapshot(adv.state, t0 + 28 * MIN).plannedSeconds, 7 * 60, 'upcoming shortBreak uses custom 7m');
  });

  test('Flowtime counts up, ignores TICK/ADVANCE/EXTEND, and handles <300s vs >=300s stops', function () {
    var t0 = new Date(2026, 11, 26, 9, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'SET_PRESET', presetId: 'flowtime' }, t0).state;
    var idleSnap = TimerEngine.getSnapshot(s, t0);
    assertEq(idleSnap.isFlowtimeFocus, true, 'isFlowtimeFocus');
    assertEq(idleSnap.plannedSeconds, null, 'plannedSeconds null');
    assertEq(idleSnap.canExtend, false, 'extend disabled in flowtime focus');

    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    var t2h = t0 + 120 * MIN;
    var tickRes = TimerEngine.dispatch(s, { type: 'TICK' }, t2h);
    assertEq(tickRes.state.phaseStatus, 'running', 'flowtime never auto-completes on TICK');
    assertEq(tickRes.events.length, 0, 'no events on TICK');
    assertEq(TimerEngine.dispatch(s, { type: 'ADVANCE' }, t2h).state, s, 'ADVANCE rejected in flowtime focus');
    assertEq(TimerEngine.dispatch(s, { type: 'EXTEND', minutes: 5 }, t2h).state, s, 'EXTEND rejected in flowtime focus');

    // Short stop: 4m 59s (299s) -> countsAsPomodoro false, cycle unchanged, min 1m break
    var shortStop = TimerEngine.dispatch(s, { type: 'STOP_FLOWTIME' }, t0 + 299 * SEC);
    assertEq(shortStop.events.length, 1, 'logs short flowtime session');
    var shortLog = shortStop.events[0].log;
    assertEq(shortLog.plannedSeconds, null, 'plannedSeconds null in log');
    assertEq(shortLog.actualSeconds, 299, 'exact 299s logged');
    assertEq(shortLog.countsAsPomodoro, false, '299s does not count as pomodoro');
    assertEq(shortStop.state.completedFocusInCycle, 0, 'cycle not incremented for <300s');
    assertEq(shortStop.state.phase, 'shortBreak', 'enters shortBreak');
    assertEq(shortStop.state.phaseStatus, 'running', 'starts break by default');
    assertEq(TimerEngine.getSnapshot(shortStop.state, t0 + 299 * SEC).plannedSeconds, 60, 'min 1m suggested break');

    // Qualifying stop: 25m (1500s) with startBreak: false -> countsAsPomodoro true, cycle=1, 5m idle break
    var s2 = TimerEngine.dispatch(TimerEngine.createInitialState(), { type: 'SET_PRESET', presetId: 'flowtime' }, t0).state;
    s2 = TimerEngine.dispatch(s2, { type: 'START' }, t0).state;
    s2 = TimerEngine.dispatch(s2, { type: 'PAUSE' }, t0 + 10 * MIN).state;
    s2 = TimerEngine.dispatch(s2, { type: 'RESUME' }, t0 + 15 * MIN).state; // 5m paused
    // Elapsed at t0+30m is 25m (1500s); suggested break = round(1500/300) = 5m
    var flowSnap = TimerEngine.getSnapshot(s2, t0 + 30 * MIN);
    assertEq(flowSnap.elapsedSeconds, 1500, 'flowtime excludes pause time');
    assertEq(flowSnap.suggestedBreakMinutes, 5, 'live suggestedBreakMinutes is 5');

    var qualStop = TimerEngine.dispatch(s2, { type: 'STOP_FLOWTIME', startBreak: false }, t0 + 30 * MIN);
    var qualLog = qualStop.events[0].log;
    assertEq(qualLog.actualSeconds, 1500, 'exact 1500s logged');
    assertEq(qualLog.plannedSeconds, null, 'plannedSeconds null');
    assertEq(qualLog.countsAsPomodoro, true, '1500s counts as pomodoro');
    assertEq(qualStop.state.completedFocusInCycle, 1, 'cycle incremented');
    assertEq(qualStop.state.phase, 'shortBreak', 'moves to shortBreak');
    assertEq(qualStop.state.phaseStatus, 'idle', 'startBreak false leaves break idle');
    assertEq(TimerEngine.getSnapshot(qualStop.state, t0 + 30 * MIN).plannedSeconds, 5 * 60, 'break uses suggested 5m');
    assertEq(TimerEngine.getSnapshot(qualStop.state, t0 + 30 * MIN).canExtend, false, 'idle break cannot extend');

    // Exact boundary: 300s counts as pomodoro; 42m -> round(2520/300) = 8m
    var s3 = TimerEngine.dispatch(TimerEngine.createInitialState(), { type: 'SET_PRESET', presetId: 'flowtime' }, t0).state;
    s3 = TimerEngine.dispatch(s3, { type: 'START' }, t0).state;
    var exact300 = TimerEngine.dispatch(s3, { type: 'STOP_FLOWTIME' }, t0 + 300 * SEC);
    assertEq(exact300.events[0].log.countsAsPomodoro, true, 'exactly 300s counts as pomodoro');
    assertEq(exact300.state.completedFocusInCycle, 1, 'cycle incremented at 300s');

    var s4 = TimerEngine.dispatch(TimerEngine.createInitialState(), { type: 'SET_PRESET', presetId: 'flowtime' }, t0).state;
    s4 = TimerEngine.dispatch(s4, { type: 'START' }, t0).state;
    s4 = TimerEngine.dispatch(s4, { type: 'SET_PRESET', presetId: 'classic' }, t0 + 10 * MIN).state;
    var stop42 = TimerEngine.dispatch(s4, { type: 'STOP_FLOWTIME' }, t0 + 42 * MIN);
    assertEq(stop42.state.suggestedBreakMinutes, 8, '42m suggests 8m break');
    assertEq(stop42.state.presetId, 'classic', 'pending classic applied after stop');
    assertEq(TimerEngine.getSnapshot(stop42.state, t0 + 42 * MIN).plannedSeconds, 8 * 60, 'break still honors 8m suggested');
    var afterBreak = TimerEngine.dispatch(stop42.state, { type: 'ADVANCE' }, t0 + 50 * MIN);
    assertEq(TimerEngine.getSnapshot(afterBreak.state, t0 + 50 * MIN).plannedSeconds, 25 * 60, 'next focus uses classic 25m');
  });

  test('EXTEND +1/+5 works in running, paused, and awaiting_start retaining overtime', function () {
    var t0 = new Date(2026, 11, 26, 10, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    // Invalid minutes rejected
    assertEq(TimerEngine.dispatch(s, { type: 'EXTEND', minutes: 3 }, t0 + MIN).state, s, 'invalid extend minutes rejected');

    // Extend while running: +5m at 10m elapsed -> remaining 20m, planned 30m
    s = TimerEngine.dispatch(s, { type: 'EXTEND', minutes: 5 }, t0 + 10 * MIN).state;
    var runSnap = TimerEngine.getSnapshot(s, t0 + 10 * MIN);
    assertEq(runSnap.plannedSeconds, 30 * 60, 'planned becomes 30m');
    assertEq(runSnap.remainingSeconds, 20 * 60, 'remaining becomes 20m');

    // Extend while paused: +1m -> remaining 21m, planned 31m
    s = TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + 10 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'EXTEND', minutes: 1 }, t0 + 12 * MIN).state;
    var pauseSnap = TimerEngine.getSnapshot(s, t0 + 12 * MIN);
    assertEq(pauseSnap.phaseStatus, 'paused', 'stays paused');
    assertEq(pauseSnap.remainingSeconds, 21 * 60, 'remaining becomes 21m');

    // Resume and go 2m into overtime (elapsed 33m at t0 + 35m)
    s = TimerEngine.dispatch(s, { type: 'RESUME' }, t0 + 12 * MIN).state;
    s = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 35 * MIN).state;
    assertEq(s.phaseStatus, 'awaiting_start', 'enters awaiting_start');
    assertEq(s.alarmActive, true, 'alarmActive true');
    assertEq(TimerEngine.getSnapshot(s, t0 + 35 * MIN).overtimeSeconds, 2 * 60, '2m overtime before extend');

    // Extend +5m in awaiting_start: clears alarm, returns to running, remaining=5m, elapsed=33m, target=now+5m
    s = TimerEngine.dispatch(s, { type: 'EXTEND', minutes: 5 }, t0 + 35 * MIN).state;
    var extSnap = TimerEngine.getSnapshot(s, t0 + 35 * MIN);
    assertEq(extSnap.phaseStatus, 'running', 'returns to running');
    assertEq(extSnap.alarmActive, false, 'alarm cleared');
    assertEq(extSnap.remainingSeconds, 5 * 60, 'full +5m countdown granted');
    assertEq(extSnap.elapsedSeconds, 33 * 60, 'already-elapsed overtime retained');
    assertEq(extSnap.overtimeSeconds, 0, 'overtime reset while running extended segment');
    assertEq(s.targetEndMs, t0 + 40 * MIN, 'targetEndMs = nowMs + addMs');

    // Finish 5m later -> actualSeconds = 38m (25+5+1+2 overtime+5 extend)
    var adv = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 40 * MIN);
    assertEq(adv.events[0].log.actualSeconds, 38 * 60, 'final actualSeconds includes all elapsed + overtime + extensions');
  });

  test('Break Debt accrues un-taken rounded minutes excluding voluntary +1/+5 extensions and caps at 60', function () {
    var t0 = new Date(2026, 11, 26, 11, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    // Advance into shortBreak (5m)
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    s = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 25 * MIN).state;
    assertEq(s.phase, 'shortBreak', 'on shortBreak');

    // Extend voluntarily by +5m at 2m30s elapsed, then skip immediately!
    // Un-taken base break = 5m - 2m30s = 2m30s -> rounds to 3m (voluntary +5m excluded!)
    s = TimerEngine.dispatch(s, { type: 'EXTEND', minutes: 5 }, t0 + 27.5 * MIN).state;
    var skipRes = TimerEngine.dispatch(s, { type: 'SKIP_BREAK' }, t0 + 27.5 * MIN);
    assertEq(skipRes.state.phase, 'focus', 'transitions to focus');
    assertEq(skipRes.state.phaseStatus, 'idle', 'focus is idle');
    assertEq(skipRes.state.breakDebtMinutes, 3, 'accrues 3m excluding voluntary +5m extension');

    // Verify cap at 60 min by repeatedly skipping 15m longBreaks (custom 1/1/15)
    s = skipRes.state;
    s = TimerEngine.dispatch(s, {
      type: 'SET_PRESET',
      presetId: 'custom',
      durationsMin: { focus: 1, shortBreak: 1, longBreak: 15 },
      longBreakInterval: 1
    }, t0 + 30 * MIN).state;

    for (var i = 0; i < 5; i++) {
      s = TimerEngine.dispatch(s, { type: 'START' }, t0 + 30 * MIN).state;
      s = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 31 * MIN).state;
      assertEq(s.phase, 'longBreak', 'iteration ' + i + ' on longBreak');
      s = TimerEngine.dispatch(s, { type: 'SKIP_BREAK' }, t0 + 31 * MIN).state;
      assertEq(s.completedFocusInCycle, 0, 'skipping longBreak resets cycle to 0');
    }
    assertEq(s.breakDebtMinutes, 60, 'break debt capped at 60 minutes');
  });

  test('REDEEM_DEBT adds min(5, debt) chunk in idle/running/awaiting_start and never drops below 0', function () {
    var t0 = new Date(2026, 11, 26, 12, 0, 0).getTime();
    var s = TimerEngine.sanitizeState({
      phase: 'shortBreak',
      phaseStatus: 'idle',
      breakDebtMinutes: 8
    });

    // Cannot redeem on focus
    var focusState = TimerEngine.sanitizeState({ phase: 'focus', phaseStatus: 'idle', breakDebtMinutes: 8 });
    assertEq(TimerEngine.dispatch(focusState, { type: 'REDEEM_DEBT' }, t0).state, focusState, 'cannot redeem on focus');

    // Idle break (5m), redeem 5m -> 10m break, 3m debt left
    var r1 = TimerEngine.dispatch(s, { type: 'REDEEM_DEBT' }, t0).state;
    assertEq(r1.breakDebtMinutes, 3, 'debt 8 -> 3');
    assertEq(TimerEngine.getSnapshot(r1, t0).plannedSeconds, 10 * 60, 'idle break extended to 10m');

    // Start break, run 10m into awaiting_start, redeem remaining 3m -> returns to running with 3m left, 0m debt
    var r2 = TimerEngine.dispatch(r1, { type: 'START' }, t0).state;
    r2 = TimerEngine.dispatch(r2, { type: 'TICK' }, t0 + 11 * MIN).state;
    assertEq(r2.phaseStatus, 'awaiting_start', 'break in awaiting_start');
    var r3 = TimerEngine.dispatch(r2, { type: 'REDEEM_DEBT' }, t0 + 11 * MIN).state;
    assertEq(r3.breakDebtMinutes, 0, 'debt 3 -> 0');
    assertEq(r3.phaseStatus, 'running', 'returns to running from awaiting_start');
    assertEq(r3.alarmActive, false, 'alarm cleared');
    assertEq(TimerEngine.getSnapshot(r3, t0 + 11 * MIN).remainingSeconds, 3 * 60, '3m chunk added');

    // Further redeem is no-op
    assertEq(TimerEngine.dispatch(r3, { type: 'REDEEM_DEBT' }, t0 + 11 * MIN).state, r3, '0 debt redeem is no-op');

    // Re-skipping redeemed break preserves owed debt
    var s2 = TimerEngine.sanitizeState({ phase: 'shortBreak', phaseStatus: 'idle', breakDebtMinutes: 5 });
    s2 = TimerEngine.dispatch(s2, { type: 'REDEEM_DEBT' }, t0).state; // 10m break, 0 debt
    s2 = TimerEngine.dispatch(s2, { type: 'SKIP_BREAK' }, t0).state;
    assertEq(s2.breakDebtMinutes, 10, 'skipping 5m base + 5m redeemed restores 10m debt');
  });

  test('resetDayIfNeeded and RESET_DAY clear breakDebtMinutes and hydration without shortening active break', function () {
    var t0 = new Date(2026, 11, 26, 23, 55, 0).getTime();
    var s = TimerEngine.sanitizeState({ phase: 'shortBreak', phaseStatus: 'idle', breakDebtMinutes: 12 });
    s = TimerEngine.dispatch(s, { type: 'REDEEM_DEBT' }, t0).state; // 10m break, 7m debt left
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    var data = {
      schemaVersion: 1,
      hydration: { dayKey: '2026-12-26', cups: 6 },
      timer: s
    };

    var sameDay = StoreRepository.resetDayIfNeeded(data, '2026-12-26');
    assertEq(sameDay.changed, false, 'no reset on same day');
    assertEq(sameDay.dayChanged, false, 'dayChanged false');

    var nextDay = StoreRepository.resetDayIfNeeded(data, '2026-12-27');
    assertEq(nextDay.changed, true, 'reset on new day');
    assertEq(nextDay.dayChanged, true, 'dayChanged true');
    assertEq(nextDay.data.hydration.dayKey, '2026-12-27', 'hydration dayKey updated');
    assertEq(nextDay.data.hydration.cups, 0, 'hydration cups reset to 0');
    assertEq(nextDay.data.timer.breakDebtMinutes, 0, 'breakDebtMinutes reset to 0');
    assertEq(nextDay.data.timer.targetEndMs, s.targetEndMs, 'active break targetEndMs NOT shortened');
    assertEq(TimerEngine.getSnapshot(nextDay.data.timer, t0 + 5 * MIN).remainingSeconds, 5 * 60, 'active break keeps full remaining time');

    // RESET_DAY reducer action also preserves active break
    var resetState = TimerEngine.dispatch(s, { type: 'RESET_DAY' }, t0 + 5 * MIN).state;
    assertEq(resetState.breakDebtMinutes, 0, 'RESET_DAY clears debt');
    assertEq(resetState.targetEndMs, s.targetEndMs, 'RESET_DAY does not shorten active break');
  });

  test('RESET_CYCLE resets only completedFocusInCycle', function () {
    var t0 = new Date(2026, 11, 26, 13, 0, 0).getTime();
    var s = TimerEngine.sanitizeState({
      completedFocusInCycle: 3,
      breakDebtMinutes: 15,
      activeTaskId: 'task-1',
      phase: 'shortBreak',
      phaseStatus: 'idle'
    });
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    var res = TimerEngine.dispatch(s, { type: 'RESET_CYCLE' }, t0 + MIN).state;
    assertEq(res.completedFocusInCycle, 0, 'cycle reset to 0');
    assertEq(res.breakDebtMinutes, 15, 'break debt preserved');
    assertEq(res.activeTaskId, 'task-1', 'activeTaskId preserved');
    assertEq(res.phaseStatus, 'running', 'running break preserved');
  });

  // ===== T4 Strict Mode, Interruption Log, Task Snapshotting =====

  test('Strict Mode toggle allowed only while idle', function () {
    var t0 = 1700000000000;
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'SET_STRICT_MODE', enabled: true }, t0).state;
    assertEq(s.strictMode, true, 'enabled while idle');

    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;
    assertEq(TimerEngine.getSnapshot(s, t0).canToggleStrict, false, 'canToggleStrict false while running');
    assertEq(TimerEngine.dispatch(s, { type: 'SET_STRICT_MODE', enabled: false }, t0 + MIN).state.strictMode, true, 'locked while running');

    s = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 25 * MIN).state;
    assertEq(TimerEngine.dispatch(s, { type: 'SET_STRICT_MODE', enabled: false }, t0 + 25 * MIN).state.strictMode, true, 'locked in awaiting_start');

    // Also locked while paused in break
    var brk = TimerEngine.dispatch(s, { type: 'ADVANCE' }, t0 + 25 * MIN).state;
    brk = TimerEngine.dispatch(brk, { type: 'PAUSE' }, t0 + 26 * MIN).state;
    assertEq(TimerEngine.dispatch(brk, { type: 'SET_STRICT_MODE', enabled: false }, t0 + 26 * MIN).state.strictMode, true, 'locked while paused');
  });

  test('Strict Mode enforces focus-only locks during running and awaiting_start, leaves breaks and Flowtime unrestricted', function () {
    var t0 = new Date(2026, 11, 26, 14, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'SET_ACTIVE_TASK', taskId: 't-active' }, t0).state;
    s = TimerEngine.dispatch(s, { type: 'SET_STRICT_MODE', enabled: true }, t0).state;
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    // Running focus locks
    var runSnap = TimerEngine.getSnapshot(s, t0 + MIN);
    assertEq(runSnap.canPause, false, 'canPause false in strict focus running');
    assertEq(runSnap.canSwitchTask, false, 'canSwitchTask false in strict focus running');
    assertEq(runSnap.canResetCycle, false, 'canResetCycle false in strict focus running');
    assertEq(TimerEngine.canDeleteTask(s, 't-active'), false, 'active task delete blocked');
    assertEq(TimerEngine.canDeleteTask(s, 't-other'), true, 'other task delete allowed');
    assertEq(TimerEngine.dispatch(s, { type: 'PAUSE' }, t0 + MIN).state, s, 'PAUSE rejected');
    assertEq(TimerEngine.dispatch(s, { type: 'SET_ACTIVE_TASK', taskId: 't-other' }, t0 + MIN).state, s, 'SET_ACTIVE_TASK rejected');
    assertEq(TimerEngine.dispatch(s, { type: 'RESET_CYCLE' }, t0 + MIN).state, s, 'RESET_CYCLE rejected');
    assertEq(TimerEngine.dispatch(s, { type: 'RESET_PHASE' }, t0 + MIN).state, s, 'RESET_PHASE rejected');

    // awaiting_start focus keeps task/delete/cycle locked; DISMISS, EXTEND, ADVANCE remain allowed
    s = TimerEngine.dispatch(s, { type: 'TICK' }, t0 + 25 * MIN).state;
    var awSnap = TimerEngine.getSnapshot(s, t0 + 25 * MIN);
    assertEq(awSnap.canSwitchTask, false, 'task switch locked in awaiting_start');
    assertEq(awSnap.canResetCycle, false, 'reset cycle locked in awaiting_start');
    assertEq(TimerEngine.canDeleteTask(s, 't-active'), false, 'active task delete locked in awaiting_start');
    assertEq(TimerEngine.dispatch(s, { type: 'SET_ACTIVE_TASK', taskId: 't-other' }, t0 + 25 * MIN).state, s, 'SET_ACTIVE_TASK rejected in awaiting_start');
    assertEq(TimerEngine.dispatch(s, { type: 'RESET_CYCLE' }, t0 + 25 * MIN).state, s, 'RESET_CYCLE rejected in awaiting_start');
    var dis = TimerEngine.dispatch(s, { type: 'DISMISS' }, t0 + 25 * MIN + 1000).state;
    assertEq(dis.alarmActive, false, 'DISMISS allowed in strict awaiting_start');
    var ext = TimerEngine.dispatch(dis, { type: 'EXTEND', minutes: 1 }, t0 + 25 * MIN + 2000).state;
    assertEq(ext.phaseStatus, 'running', 'EXTEND allowed in strict awaiting_start');

    // Advance into break -> Strict Mode does NOT restrict breaks
    var brk = TimerEngine.dispatch(ext, { type: 'ADVANCE' }, t0 + 26 * MIN + 2000).state;
    assertEq(brk.phase, 'shortBreak', 'entered shortBreak');
    var brkSnap = TimerEngine.getSnapshot(brk, t0 + 27 * MIN);
    assertEq(brkSnap.canPause, true, 'canPause true during strict break');
    assertEq(brkSnap.canSwitchTask, true, 'canSwitchTask true during strict break');
    assertEq(brkSnap.canResetCycle, true, 'canResetCycle true during strict break');
    assertEq(TimerEngine.canDeleteTask(brk, 't-active'), true, 'can delete active task during strict break');
    brk = TimerEngine.dispatch(brk, { type: 'PAUSE' }, t0 + 27 * MIN).state;
    assertEq(brk.phaseStatus, 'paused', 'break paused in strict mode');
    brk = TimerEngine.dispatch(brk, { type: 'SET_ACTIVE_TASK', taskId: 't-other' }, t0 + 27 * MIN).state;
    assertEq(brk.activeTaskId, 't-other', 'task switched during strict break');

    // Flowtime STOP_FLOWTIME unrestricted in Strict Mode
    var flow = TimerEngine.createInitialState();
    flow = TimerEngine.dispatch(flow, { type: 'SET_PRESET', presetId: 'flowtime' }, t0).state;
    flow = TimerEngine.dispatch(flow, { type: 'SET_STRICT_MODE', enabled: true }, t0).state;
    flow = TimerEngine.dispatch(flow, { type: 'START' }, t0).state;
    assertEq(TimerEngine.dispatch(flow, { type: 'PAUSE' }, t0 + MIN).state, flow, 'strict flowtime still blocks PAUSE');
    var stopped = TimerEngine.dispatch(flow, { type: 'STOP_FLOWTIME' }, t0 + 10 * MIN);
    assertEq(stopped.events.length, 1, 'strict flowtime STOP_FLOWTIME allowed');
    assertEq(stopped.events[0].log.countsAsPomodoro, true, 'qualifying flowtime logged');
  });

  test('non-strict PAUSE and CANCEL log interruption entries and task snapshots without advancing cycle', function () {
    var t0 = new Date(2026, 11, 26, 15, 0, 0).getTime();
    var s = TimerEngine.createInitialState();
    s = TimerEngine.dispatch(s, { type: 'START' }, t0).state;

    // Non-strict PAUSE emits interruption_logged
    var pauseRes = TimerEngine.dispatch(s, { type: 'PAUSE', reason: 'Quick stretch' }, t0 + 8 * MIN);
    assertEq(pauseRes.events.length, 1, 'PAUSE emits 1 event');
    assertEq(pauseRes.events[0].type, 'interruption_logged', 'event type');
    assertEq(pauseRes.events[0].entry.kind, 'pause', 'kind is pause');
    assertEq(pauseRes.events[0].entry.reason, 'Quick stretch', 'reason recorded');
    assertEq(pauseRes.events[0].entry.dayKey, '2026-12-26', 'dayKey recorded');

    // CANCEL from paused excludes pause duration
    var cancelPaused = TimerEngine.dispatch(pauseRes.state, {
      type: 'CANCEL',
      reason: 'Urgent call',
      taskSnapshot: { title: 'Write spec', tag: 'Docs' }
    }, t0 + 20 * MIN);
    assertEq(cancelPaused.events.length, 2, 'CANCEL emits session_logged + interruption_logged');
    assertEq(cancelPaused.events[0].log.status, 'cancelled', 'status cancelled');
    assertEq(cancelPaused.events[0].log.actualSeconds, 8 * 60, 'pause excluded from cancelled actualSeconds');
    assertEq(cancelPaused.events[0].log.countsAsPomodoro, false, 'cancelled does not count as pomodoro');
    assertEq(cancelPaused.events[0].log.taskTitle, 'Write spec', 'taskTitle snapshotted');
    assertEq(cancelPaused.events[0].log.taskTag, 'Docs', 'taskTag snapshotted');
    assertEq(cancelPaused.events[1].entry.kind, 'cancel', 'interruption kind cancel');
    assertEq(cancelPaused.events[1].entry.reason, 'Urgent call', 'cancel reason recorded');
    assertEq(cancelPaused.state.completedFocusInCycle, 0, 'cycle unchanged on cancel');
    assertEq(cancelPaused.state.phaseStatus, 'idle', 'resets to idle');

    // CANCEL from running in Strict Mode
    var strict = TimerEngine.dispatch(TimerEngine.createInitialState(), { type: 'SET_STRICT_MODE', enabled: true }, t0).state;
    strict = TimerEngine.dispatch(strict, { type: 'START' }, t0).state;
    var cancelStrict = TimerEngine.dispatch(strict, {
      type: 'CANCEL',
      reason: 'Emergency',
      taskSnapshot: { title: 'Fix bug', tag: 'Eng' }
    }, t0 + 5 * MIN);
    assertEq(cancelStrict.events.length, 2, 'strict cancel allowed and logs both entries');
    assertEq(cancelStrict.events[0].log.actualSeconds, 5 * 60, 'exact 5m logged');
    assertEq(cancelStrict.state.phaseStatus, 'idle', 'returns to idle');

    // Task snapshot immutability on ADVANCE
    var task = { title: 'Original title', tag: 'Deep' };
    var advStart = TimerEngine.dispatch(TimerEngine.createInitialState(), { type: 'START' }, t0).state;
    var advRes = TimerEngine.dispatch(advStart, { type: 'ADVANCE', taskSnapshot: task }, t0 + 25 * MIN);
    task.title = 'Mutated title';
    task.tag = 'Other';
    assertEq(advRes.events[0].log.taskTitle, 'Original title', 'logged taskTitle immutable');
    assertEq(advRes.events[0].log.taskTag, 'Deep', 'logged taskTag immutable');
  });

  test('sanitizeState hardens T2/T4 fields and StoreRepository upgrades T1 objects cleanly', function () {
    var bad = TimerEngine.sanitizeState({
      presetId: 'flowtime',
      phase: 'focus',
      phaseStatus: 'awaiting_start',
      alarmActive: true,
      breakDebtMinutes: 999,
      durationsSec: { focus: null, shortBreak: -10, longBreak: Infinity },
      pendingPresetId: 'custom',
      pendingDurationsSec: { focus: 0, shortBreak: 120, longBreak: 600 },
      pendingLongBreakInterval: null,
      extraAddedMs: -500,
      redeemedDebtMs: NaN,
      activeTaskId: '   ',
      segmentStartedAtMs: 1000
    });
    assertEq(bad.phaseStatus, 'paused', 'flowtime focus awaiting_start normalized to paused');
    assertEq(bad.alarmActive, false, 'alarm cleared');
    assertEq(bad.breakDebtMinutes, 60, 'breakDebt capped at 60');
    assertEq(bad.durationsSec.focus, null, 'flowtime focus duration stays null');
    assertEq(bad.durationsSec.shortBreak, 60, 'negative shortBreak clamped to 60');
    assertEq(bad.pendingPresetId, 'custom', 'valid pendingPresetId kept');
    assertEq(bad.pendingDurationsSec.focus, 60, '0 focus clamped to 60');
    assertEq(bad.pendingLongBreakInterval, null, 'null pendingLongBreakInterval stays null');
    assertEq(bad.extraAddedMs, 0, 'negative extraAddedMs clamped to 0');
    assertEq(bad.redeemedDebtMs, 0, 'NaN redeemedDebtMs reset to 0');
    assertEq(bad.activeTaskId, null, 'blank activeTaskId normalized to null');

    // T1 backward-compatible load
    var t1Storage = makeMemoryStorage({
      'pomodo-it:v1': JSON.stringify({
        schemaVersion: 1,
        timer: { phase: 'focus', phaseStatus: 'idle' },
        sessionLogs: [{ phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: true }]
      })
    });
    var upgraded = StoreRepository.load(t1Storage);
    assertEq(upgraded.settings.presetId, 'classic', 'default settings.presetId');
    assertEq(upgraded.settings.goalMinutes, 120, 'default goalMinutes');
    assertEq(upgraded.settings.hydrationTarget, 8, 'default hydrationTarget');
    assertEq(upgraded.settings.palette, 'crimson-dusk', 'default palette');
    assertEq(upgraded.settings.ambientKind, 'off', 'default ambientKind');
    assertEq(upgraded.tasks.length, 0, 'default empty tasks');
    assertEq(upgraded.activeTaskId, null, 'default activeTaskId');
    assertEq(upgraded.hydration.cups, 0, 'default hydration cups');
    assertEq(upgraded.interruptionLogs.length, 0, 'default interruptionLogs');
    assertEq(upgraded.sessionLogs.length, 1, 'T1 sessionLogs preserved');

    // Full T2/T4 round-trip
    var saveStorage = makeMemoryStorage();
    var full = StoreRepository.createDefaultData('2026-12-26');
    full.settings.palette = 'oled-mint';
    full.settings.customDurationsMin = { focus: 45, shortBreak: 9, longBreak: 18 };
    full.tasks = [{ id: 't1', title: 'Ship T2+T4', tag: 'Core', estPomos: 3, actualPomos: 1, completed: false, createdAtMs: 123 }];
    full.activeTaskId = 't1';
    full.hydration = { dayKey: '2026-12-26', cups: 4 };
    full.interruptionLogs = [{ kind: 'pause', phase: 'focus', reason: 'Water', atMs: 456, dayKey: '2026-12-26' }];
    StoreRepository.save(full, saveStorage);
    var roundTripped = StoreRepository.load(saveStorage);
    assertEq(roundTripped.settings.palette, 'oled-mint', 'palette persisted');
    assertEq(roundTripped.settings.customDurationsMin.focus, 45, 'custom focus persisted');
    assertEq(roundTripped.tasks.length, 1, 'task persisted');
    assertEq(roundTripped.tasks[0].title, 'Ship T2+T4', 'task title persisted');
    assertEq(roundTripped.activeTaskId, 't1', 'activeTaskId persisted');
    assertEq(roundTripped.hydration.cups, 4, 'hydration cups persisted');
    assertEq(roundTripped.interruptionLogs.length, 1, 'interruptionLogs persisted');
  });

  var results = [];
  var failed = 0;
  for (var i = 0; i < tests.length; i++) {
    try {
      tests[i].fn();
      results.push({ name: tests[i].name, ok: true });
    } catch (err) {
      failed++;
      results.push({ name: tests[i].name, ok: false, error: err && err.message ? err.message : String(err) });
    }
  }

  var summary = {
    name: 'TimerEngine + StoreRepository (T1 + T2 + T4)',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  };

  root.PomodoItTestResults = summary;
  root.PomodoItTestSuites = root.PomodoItTestSuites || [];
  root.PomodoItTestSuites.push(summary);

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\n' + (tests.length - failed) + '/' + tests.length + ' tests passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
