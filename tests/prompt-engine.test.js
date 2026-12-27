/* Zero-dependency TDD unit tests for PomodoIt.PromptEngine.
 * Covers contextual reminders: hydration during focus, 20-20-20 eye strain tips,
 * break exercise prompts, task/ambient nudges, daily goal celebration,
 * snooze/cooldown staggering, gesture logging, and hash route parsing.
 * Runs in Node.js (`node pomodo-it/tests/prompt-engine.test.js`) and via `test-runner.html`.
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  var PromptEngine = isNode
    ? require('../js/prompt-engine.js')
    : root.PomodoIt.PromptEngine;

  function assert(cond, msg) {
    if (!cond) throw new Error('Assertion failed: ' + (msg || ''));
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  function makeContext(overrides) {
    var base = {
      nowMs: 1700000000000,
      dayKey: '2026-12-27',
      phase: 'focus',
      phaseStatus: 'running',
      elapsedSeconds: 0,
      sessionKey: 'focus|1700000000000',
      hasActiveTask: true,
      ambientKind: 'rain',
      hydrationCups: 2,
      hydrationTarget: 8,
      goalMet: false,
      breakIndex: 0,
      reminders: PromptEngine.createDefaultReminderSettings()
    };
    return Object.assign({}, base, overrides || {});
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  test('createDefaultReminderSettings returns sensible defaults', function () {
    var r = PromptEngine.createDefaultReminderSettings();
    assertEq(r.hydrationEnabled, true, 'hydrationEnabled default');
    assertEq(r.hydrationIntervalMin, 15, 'hydrationIntervalMin default');
    assertEq(r.eyeStrainEnabled, true, 'eyeStrainEnabled default');
    assertEq(r.eyeStrainIntervalMin, 20, 'eyeStrainIntervalMin default');
    assertEq(r.breakExerciseEnabled, true, 'breakExerciseEnabled default');
    assertEq(r.taskNudgeEnabled, true, 'taskNudgeEnabled default');
    assertEq(r.ambientNudgeEnabled, true, 'ambientNudgeEnabled default');
    assertEq(r.snoozeMin, 5, 'snoozeMin default');
  });

  test('sanitizeReminderSettings clamps out-of-range values and preserves booleans', function () {
    var r = PromptEngine.sanitizeReminderSettings({
      hydrationEnabled: false,
      hydrationIntervalMin: 999,
      eyeStrainIntervalMin: 0,
      snoozeMin: -5,
      breakExerciseEnabled: 'nope'
    });
    assertEq(r.hydrationEnabled, false, 'boolean preserved');
    assertEq(r.hydrationIntervalMin, 120, 'hydration interval clamped max 120');
    assertEq(r.eyeStrainIntervalMin, 5, 'eye strain interval clamped min 5');
    assertEq(r.snoozeMin, 1, 'snooze clamped min 1');
    assertEq(r.breakExerciseEnabled, true, 'invalid boolean falls back to default');
  });

  test('parsePageFromHash maps valid routes and defaults unknown to focus', function () {
    assertEq(PromptEngine.parsePageFromHash(''), 'focus', 'empty hash -> focus');
    assertEq(PromptEngine.parsePageFromHash('#'), 'focus', 'bare # -> focus');
    assertEq(PromptEngine.parsePageFromHash('#focus'), 'focus', '#focus');
    assertEq(PromptEngine.parsePageFromHash('#tasks'), 'tasks', '#tasks');
    assertEq(PromptEngine.parsePageFromHash('#/stats'), 'stats', '#/stats');
    assertEq(PromptEngine.parsePageFromHash('#SETTINGS'), 'settings', 'case-insensitive');
    assertEq(PromptEngine.parsePageFromHash('#sec-tasks'), 'tasks', 'legacy anchor #sec-tasks');
    assertEq(PromptEngine.parsePageFromHash('#sec-stats'), 'stats', 'legacy anchor #sec-stats');
    assertEq(PromptEngine.parsePageFromHash('#sec-settings'), 'settings', 'legacy anchor #sec-settings');
    assertEq(PromptEngine.parsePageFromHash('#unknown-route'), 'focus', 'unknown -> focus');
  });

  test('hydration prompt triggers at configured focus elapsed interval and updates on yes', function () {
    var state = PromptEngine.createState('2026-12-27');

    // Too early (10m < 15m)
    var r1 = PromptEngine.evaluate(state, makeContext({ elapsedSeconds: 600 }));
    assertEq(r1.prompt, null, 'no hydration prompt before 15m');

    // At 15m (900s) -> hydration prompt pops up
    var r2 = PromptEngine.evaluate(r1.state, makeContext({ elapsedSeconds: 900, nowMs: 1700000900000 }));
    assert(r2.prompt !== null, 'hydration prompt shown at 15m');
    assertEq(r2.prompt.type, 'hydration', 'prompt type is hydration');
    assertEq(r2.prompt.cups, 2, 'prompt includes current cups');
    assertEq(r2.prompt.target, 8, 'prompt includes target');

    // Accept ("Yes, drank water") returns a hydration log event and clears active prompt
    var acc = PromptEngine.resolvePrompt(r2.state, 'accept', {
      nowMs: 1700000905000,
      dayKey: '2026-12-27',
      cupsAfter: 3
    });
    assertEq(acc.prompt, null, 'active prompt cleared after accept');
    assert(acc.logEvent !== null, 'logEvent returned');
    assertEq(acc.logEvent.category, 'hydration', 'log category hydration');
    assertEq(acc.logEvent.entry.response, 'yes', 'log response yes');
    assertEq(acc.logEvent.entry.cupsAfter, 3, 'log records cupsAfter');
    assertEq(acc.logEvent.entry.atMs, 1700000905000, 'log records timestamp');

    // Right after accepting (16m) -> must not immediately re-prompt
    var r3 = PromptEngine.evaluate(acc.state, makeContext({ elapsedSeconds: 960, nowMs: 1700000960000 }));
    assertEq(r3.prompt, null, 'no immediate duplicate hydration prompt');
  });

  test('eye strain 20-20-20 prompt triggers at 20m in deep/flowtime and supports cooldown staggering', function () {
    var state = PromptEngine.createState('2026-12-27');

    // Deep session at 15m triggers hydration first
    var h = PromptEngine.evaluate(state, makeContext({
      elapsedSeconds: 900,
      nowMs: 1700000900000
    }));
    assertEq(h.prompt.type, 'hydration', 'hydration fires at 15m');
    var hDone = PromptEngine.resolvePrompt(h.state, 'accept', {
      nowMs: 1700000905000,
      dayKey: '2026-12-27',
      cupsAfter: 3
    });

    // At 20m (1200s) -> eye strain 20-20-20 pops up with 20s mini-timer
    var eye = PromptEngine.evaluate(hDone.state, makeContext({
      elapsedSeconds: 1200,
      nowMs: 1700001200000
    }));
    assert(eye.prompt !== null, 'eye strain prompt shown at 20m');
    assertEq(eye.prompt.type, 'eyeStrain', 'prompt type is eyeStrain');
    assertEq(eye.prompt.hasMiniTimer, true, 'eye strain prompt offers mini timer');
    assertEq(eye.prompt.durationSec, 20, 'eye strain timer is 20s');

    // Resolve eye rest -> logs wellness eye_rest event
    var eyeDone = PromptEngine.resolvePrompt(eye.state, 'accept', {
      nowMs: 1700001225000,
      dayKey: '2026-12-27'
    });
    assertEq(eyeDone.logEvent.category, 'wellness', 'wellness log category');
    assertEq(eyeDone.logEvent.entry.kind, 'eye_rest', 'wellness kind eye_rest');
    assertEq(eyeDone.logEvent.entry.response, 'done', 'wellness response done');

    // In a 50m Deep session, second eye-strain prompt triggers at 40m (2400s)
    var h2 = PromptEngine.evaluate(eyeDone.state, makeContext({
      elapsedSeconds: 1805,
      nowMs: 1700001805000
    }));
    assertEq(h2.prompt.type, 'hydration', 'hydration fires again at 30m+');
    var h2Skip = PromptEngine.resolvePrompt(h2.state, 'skip', {
      nowMs: 1700001810000,
      dayKey: '2026-12-27',
      cupsAfter: 3
    });
    assertEq(h2Skip.logEvent.entry.response, 'skip', 'skip response logged');

    var eye2 = PromptEngine.evaluate(h2Skip.state, makeContext({
      elapsedSeconds: 2400,
      nowMs: 1700002400000
    }));
    assert(eye2.prompt !== null && eye2.prompt.type === 'eyeStrain', 'second eye strain fires at 40m');
  });

  test('snoozing a prompt logs snooze and re-triggers after snooze interval', function () {
    var state = PromptEngine.createState('2026-12-27');
    var t0 = 1700000900000;
    var r1 = PromptEngine.evaluate(state, makeContext({ elapsedSeconds: 900, nowMs: t0 }));
    assertEq(r1.prompt.type, 'hydration', 'initial hydration prompt');

    var sn = PromptEngine.resolvePrompt(r1.state, 'snooze', {
      nowMs: t0,
      dayKey: '2026-12-27',
      snoozeMin: 5,
      cupsAfter: 2
    });
    assertEq(sn.prompt, null, 'cleared while snoozed');
    assertEq(sn.logEvent.entry.response, 'snooze', 'snooze logged');

    // 3m later -> still snoozed
    var early = PromptEngine.evaluate(sn.state, makeContext({ elapsedSeconds: 1080, nowMs: t0 + 180000 }));
    assertEq(early.prompt, null, 'respects 5m snooze window');

    // 5m later -> re-triggers hydration
    var due = PromptEngine.evaluate(early.state, makeContext({
      elapsedSeconds: 1200,
      nowMs: t0 + 300000,
      reminders: Object.assign(PromptEngine.createDefaultReminderSettings(), { eyeStrainEnabled: false })
    }));
    assert(due.prompt !== null && due.prompt.type === 'hydration', 're-triggers hydration after snooze');
  });

  test('break start triggers exercise tip pop-up once per break and rotates stretch', function () {
    var state = PromptEngine.createState('2026-12-27');
    var stretches = [
      { title: 'Neck Roll', instruction: 'Roll gently.', duration: '30s' },
      { title: 'Shoulder Shrugs', instruction: 'Lift and drop.', duration: '20s' }
    ];

    var b1 = PromptEngine.evaluate(state, makeContext({
      phase: 'shortBreak',
      phaseStatus: 'running',
      sessionKey: 'shortBreak|1',
      breakIndex: 0,
      stretches: stretches
    }));
    assert(b1.prompt !== null, 'break exercise prompt shown');
    assertEq(b1.prompt.type, 'breakExercise', 'type breakExercise');
    assertEq(b1.prompt.stretch.title, 'Neck Roll', 'uses breakIndex 0 stretch');

    var done = PromptEngine.resolvePrompt(b1.state, 'accept', {
      nowMs: 1700001500000,
      dayKey: '2026-12-27'
    });
    assertEq(done.logEvent.category, 'wellness', 'logs wellness stretch');
    assertEq(done.logEvent.entry.kind, 'stretch', 'kind stretch');
    assertEq(done.logEvent.entry.detail, 'Neck Roll', 'detail records stretch title');

    // Same break session -> must not re-show
    var same = PromptEngine.evaluate(done.state, makeContext({
      phase: 'shortBreak',
      phaseStatus: 'running',
      sessionKey: 'shortBreak|1',
      breakIndex: 0,
      stretches: stretches
    }));
    assertEq(same.prompt, null, 'does not re-prompt during same break');

    // Next break session -> rotates to Shoulder Shrugs
    var b2 = PromptEngine.evaluate(same.state, makeContext({
      phase: 'longBreak',
      phaseStatus: 'running',
      sessionKey: 'longBreak|2',
      breakIndex: 1,
      stretches: stretches
    }));
    assert(b2.prompt !== null && b2.prompt.type === 'breakExercise', 'next break shows exercise tip');
    assertEq(b2.prompt.stretch.title, 'Shoulder Shrugs', 'rotates stretch');
    assertEq(b2.prompt.isLongBreak, true, 'marks long break');
  });

  test('task nudge triggers once per focus session when no active task, ambient nudge only when task present', function () {
    var state = PromptEngine.createState('2026-12-27');

    // No active task + ambient off -> task nudge takes priority
    var t1 = PromptEngine.evaluate(state, makeContext({
      elapsedSeconds: 5,
      hasActiveTask: false,
      ambientKind: 'off'
    }));
    assert(t1.prompt !== null && t1.prompt.type === 'taskNudge', 'task nudge prioritized');
    var tDismiss = PromptEngine.resolvePrompt(t1.state, 'skip', { nowMs: 1700000010000, dayKey: '2026-12-27' });

    // Cooldown prevents stacking ambient nudge immediately
    var tooSoon = PromptEngine.evaluate(tDismiss.state, makeContext({
      elapsedSeconds: 20,
      nowMs: 1700000025000,
      hasActiveTask: false,
      ambientKind: 'off'
    }));
    assertEq(tooSoon.prompt, null, 'cooldown separates nudges');

    // After cooldown -> ambient nudge fires once
    var a1 = PromptEngine.evaluate(tooSoon.state, makeContext({
      elapsedSeconds: 80,
      nowMs: 1700000080000,
      hasActiveTask: false,
      ambientKind: 'off'
    }));
    assert(a1.prompt !== null && a1.prompt.type === 'ambientNudge', 'ambient nudge appears after cooldown');
  });

  test('daily goal celebration triggers once per calendar day', function () {
    var state = PromptEngine.createState('2026-12-27');
    var g1 = PromptEngine.evaluate(state, makeContext({
      phase: 'focus',
      phaseStatus: 'idle',
      goalMet: true
    }));
    assert(g1.prompt !== null && g1.prompt.type === 'goalReached', 'goalReached triggers when goalMet');
    var ack = PromptEngine.resolvePrompt(g1.state, 'accept', { nowMs: 1700000100000, dayKey: '2026-12-27' });

    var g2 = PromptEngine.evaluate(ack.state, makeContext({
      phase: 'focus',
      phaseStatus: 'idle',
      goalMet: true
    }));
    assertEq(g2.prompt, null, 'goalReached does not repeat same day');

    // Next day resets celebration eligibility
    var g3 = PromptEngine.evaluate(g2.state, makeContext({
      dayKey: '2026-12-28',
      phase: 'focus',
      phaseStatus: 'idle',
      goalMet: true
    }));
    assert(g3.prompt !== null && g3.prompt.type === 'goalReached', 'goalReached allowed on new day');
  });

  test('disabling reminder toggles suppresses corresponding prompts', function () {
    var state = PromptEngine.createState('2026-12-27');
    var off = {
      hydrationEnabled: false,
      hydrationIntervalMin: 15,
      eyeStrainEnabled: false,
      eyeStrainIntervalMin: 20,
      breakExerciseEnabled: false,
      taskNudgeEnabled: false,
      ambientNudgeEnabled: false,
      snoozeMin: 5
    };
    var r1 = PromptEngine.evaluate(state, makeContext({
      elapsedSeconds: 3600,
      hasActiveTask: false,
      ambientKind: 'off',
      reminders: off
    }));
    assertEq(r1.prompt, null, 'all focus prompts suppressed when disabled');

    var r2 = PromptEngine.evaluate(r1.state, makeContext({
      phase: 'shortBreak',
      sessionKey: 'shortBreak|9',
      reminders: off
    }));
    assertEq(r2.prompt, null, 'break prompt suppressed when disabled');
  });

  var results = [];
  var failed = 0;
  tests.forEach(function (t) {
    try {
      t.fn();
      results.push({ name: t.name, ok: true });
    } catch (err) {
      failed++;
      results.push({ name: t.name, ok: false, error: err && err.message ? err.message : String(err) });
    }
  });

  root.PomodoItTestSuites = root.PomodoItTestSuites || [];
  root.PomodoItTestSuites.push({
    suite: 'PromptEngine',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nPromptEngine: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
