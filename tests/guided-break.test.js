/* Zero-dependency behavioral tests for T5: GuidedBreak.
 * Browser + Node compatible. Pushes suite into root.PomodoItTestSuites.
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  var GuidedBreak = isNode
    ? require('../js/guided-break.js')
    : root.PomodoIt.GuidedBreak;

  function assert(cond, msg) {
    if (!cond) throw new Error('Assertion failed: ' + msg);
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  var tests = [];
  function test(name, fn) {
    tests.push({ name: name, fn: fn });
  }

  test('EYE_REST_SEC is 20 and createEyeTimer anchors timestamp', function () {
    assertEq(GuidedBreak.EYE_REST_SEC, 20, 'EYE_REST_SEC');
    assertEq(GuidedBreak.createEyeTimer(123456), 123456, 'createEyeTimer preserves numeric nowMs');
  });

  test('getEyeTimerRemaining handles start, mid, completion, overshoot, and backward clock skew', function () {
    var t0 = 1700000000000;

    var start = GuidedBreak.getEyeTimerRemaining(t0, t0);
    assertEq(start.remainingSec, 20, 'remaining at start');
    assertEq(start.done, false, 'done false at start');

    var mid = GuidedBreak.getEyeTimerRemaining(t0, t0 + 7500);
    assertEq(mid.remainingSec, 13, 'remaining rounds up at 7.5s elapsed');
    assertEq(mid.done, false, 'done false mid-way');

    var almost = GuidedBreak.getEyeTimerRemaining(t0, t0 + 19001);
    assertEq(almost.remainingSec, 1, 'remaining 1s with 999ms left');
    assertEq(almost.done, false, 'done false with 999ms left');

    var exactDone = GuidedBreak.getEyeTimerRemaining(t0, t0 + 20000);
    assertEq(exactDone.remainingSec, 0, 'remaining 0 at 20s');
    assertEq(exactDone.done, true, 'done true at 20s');

    var overshoot = GuidedBreak.getEyeTimerRemaining(t0, t0 + 35000);
    assertEq(overshoot.remainingSec, 0, 'remaining clamped to 0 past 20s');
    assertEq(overshoot.done, true, 'done true past 20s');

    var skew = GuidedBreak.getEyeTimerRemaining(t0, t0 - 5000);
    assertEq(skew.remainingSec, 20, 'backward clock skew clamped to 20s');
    assertEq(skew.done, false, 'backward clock skew not done');
  });

  test('getBreathState traverses Box 4-4-4-4 boundaries and wraps cleanly', function () {
    var s0 = GuidedBreak.getBreathState('box', 0);
    assertEq(s0.stepLabel, 'Inhale', 'box t=0 label');
    assertEq(s0.stepRemainingSec, 4, 'box t=0 remaining');
    assertEq(s0.scale, 1.35, 'box t=0 scale');
    assertEq(s0.cycleProgress, 0, 'box t=0 progress');

    var s3 = GuidedBreak.getBreathState('box', 3.2);
    assertEq(s3.stepLabel, 'Inhale', 'box t=3.2 label');
    assertEq(s3.stepRemainingSec, 1, 'box t=3.2 remaining');

    var s4 = GuidedBreak.getBreathState('box', 4);
    assertEq(s4.stepLabel, 'Hold', 'box t=4 label');
    assertEq(s4.stepRemainingSec, 4, 'box t=4 remaining');
    assertEq(s4.scale, 1.35, 'box t=4 scale');
    assertEq(s4.cycleProgress, 0.25, 'box t=4 progress');

    var s8 = GuidedBreak.getBreathState('box', 8);
    assertEq(s8.stepLabel, 'Exhale', 'box t=8 label');
    assertEq(s8.stepRemainingSec, 4, 'box t=8 remaining');
    assertEq(s8.scale, 0.85, 'box t=8 scale');
    assertEq(s8.cycleProgress, 0.5, 'box t=8 progress');

    var s12 = GuidedBreak.getBreathState('box', 12);
    assertEq(s12.stepLabel, 'Hold', 'box t=12 label');
    assertEq(s12.stepRemainingSec, 4, 'box t=12 remaining');
    assertEq(s12.scale, 0.85, 'box t=12 scale');
    assertEq(s12.cycleProgress, 0.75, 'box t=12 progress');

    var wrapped = GuidedBreak.getBreathState('box', 16);
    assertEq(wrapped.stepLabel, 'Inhale', 'box t=16 wraps to Inhale');
    assertEq(wrapped.stepRemainingSec, 4, 'box t=16 remaining');
    assertEq(wrapped.cycleProgress, 0, 'box t=16 progress');

    var negative = GuidedBreak.getBreathState('box', -5);
    assertEq(negative.stepLabel, 'Inhale', 'negative elapsed clamped to 0');
    assertEq(negative.stepRemainingSec, 4, 'negative elapsed remaining');
  });

  test('getBreathState traverses 4-7-8 Calm boundaries and wraps cleanly', function () {
    var s0 = GuidedBreak.getBreathState('calm', 0);
    assertEq(s0.stepLabel, 'Inhale', 'calm t=0 label');
    assertEq(s0.stepRemainingSec, 4, 'calm t=0 remaining');
    assertEq(s0.scale, 1.35, 'calm t=0 scale');

    var s4 = GuidedBreak.getBreathState('calm', 4);
    assertEq(s4.stepLabel, 'Hold', 'calm t=4 label');
    assertEq(s4.stepRemainingSec, 7, 'calm t=4 remaining');
    assertEq(s4.scale, 1.35, 'calm t=4 scale');

    var s10 = GuidedBreak.getBreathState('calm', 10.5);
    assertEq(s10.stepLabel, 'Hold', 'calm t=10.5 label');
    assertEq(s10.stepRemainingSec, 1, 'calm t=10.5 remaining');

    var s11 = GuidedBreak.getBreathState('calm', 11);
    assertEq(s11.stepLabel, 'Exhale', 'calm t=11 label');
    assertEq(s11.stepRemainingSec, 8, 'calm t=11 remaining');
    assertEq(s11.scale, 0.85, 'calm t=11 scale');

    var wrapped = GuidedBreak.getBreathState('calm', 19);
    assertEq(wrapped.stepLabel, 'Inhale', 'calm t=19 wraps to Inhale');
    assertEq(wrapped.stepRemainingSec, 4, 'calm t=19 remaining');
    assertEq(wrapped.cycleProgress, 0, 'calm t=19 progress');

    var doubleWrap = GuidedBreak.getBreathState('calm', 38 + 11);
    assertEq(doubleWrap.stepLabel, 'Exhale', 'calm multiple wraps');
    assertEq(doubleWrap.stepRemainingSec, 8, 'calm multiple wraps remaining');
  });

  test('getBreathState falls back to box for unknown pattern id', function () {
    var unknown = GuidedBreak.getBreathState('nonexistent', 8);
    assertEq(unknown.stepLabel, 'Exhale', 'fallback label matches box');
    assertEq(unknown.stepRemainingSec, 4, 'fallback remaining matches box');
  });

  test('STRETCH_PROMPTS has 8 concise entries with title, instruction, and duration', function () {
    assert(Array.isArray(GuidedBreak.STRETCH_PROMPTS), 'STRETCH_PROMPTS is an array');
    assertEq(GuidedBreak.STRETCH_PROMPTS.length, 8, '8 curated stretch prompts');

    for (var i = 0; i < GuidedBreak.STRETCH_PROMPTS.length; i++) {
      var p = GuidedBreak.STRETCH_PROMPTS[i];
      assert(p && typeof p === 'object', 'prompt ' + i + ' is object');
      assert(typeof p.title === 'string' && p.title.trim().length > 0, 'prompt ' + i + ' title');
      assert(typeof p.instruction === 'string' && p.instruction.trim().length > 0, 'prompt ' + i + ' instruction');
      assert(typeof p.duration === 'string' && p.duration.trim().length > 0, 'prompt ' + i + ' duration');
    }
  });

  test('BREATH_PATTERNS defines box and calm shapes', function () {
    assert(GuidedBreak.BREATH_PATTERNS.box && GuidedBreak.BREATH_PATTERNS.box.steps.length === 4, 'box has 4 steps');
    assert(GuidedBreak.BREATH_PATTERNS.calm && GuidedBreak.BREATH_PATTERNS.calm.steps.length === 3, 'calm has 3 steps');
    assertEq(GuidedBreak.BREATH_PATTERNS.box.label, 'Box 4-4-4-4', 'box label');
    assertEq(GuidedBreak.BREATH_PATTERNS.calm.label, '4-7-8 Calm', 'calm label');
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

  var suiteResult = {
    name: 'GuidedBreak',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  };

  root.PomodoItTestSuites = root.PomodoItTestSuites || [];
  root.PomodoItTestSuites.push(suiteResult);

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\n' + suiteResult.passed + '/' + suiteResult.total + ' tests passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
