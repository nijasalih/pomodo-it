/* Zero-dependency behavioral tests for T6: AnalyticsAggregator. */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  var Analytics = isNode
    ? require('../js/analytics-aggregator.js')
    : root.PomodoIt.AnalyticsAggregator;

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  test('sums exact actualSeconds before comparing against goalMinutes * 60', function () {
    var logs = [
      { phase: 'focus', actualSeconds: 29 * 60 + 50, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: true, taskTag: 'Code' },
      { phase: 'focus', actualSeconds: 29 * 60 + 50, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: true, taskTag: 'Code' }
    ];
    // 59m 40s MUST NOT be 100% of a 60m goal!
    var s = Analytics.computeSummary(logs, [], 60, '2026-12-26');
    assertEq(s.todayFocusSeconds, 3580, 'exact summed seconds');
    assertEq(s.goalMet, false, '59m40s does not meet 60m goal');
    assertEq(s.goalPct, 99, 'clamped below 100 until exact goal reached');
    assertEq(s.todayPomodoros, 2, 'pomodoro count');

    logs.push({ phase: 'focus', actualSeconds: 20, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: false, taskTag: 'Code' });
    var met = Analytics.computeSummary(logs, [], 60, '2026-12-26');
    assertEq(met.goalMet, true, '3600s meets 60m goal');
    assertEq(met.goalPct, 100, 'goalPct 100%');
    assertEq(met.todayPomodoros, 2, 'short Flowtime log adds seconds without inflating pomodoro count');
  });

  test('streak preserves on >=1 completed focus with yesterday grace window and handles gaps', function () {
    var logs = [
      { phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-20', status: 'completed', countsAsPomodoro: true },
      { phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-21', status: 'completed', countsAsPomodoro: true },
      { phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-22', status: 'completed', countsAsPomodoro: true },
      { phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-24', status: 'completed', countsAsPomodoro: true },
      { phase: 'focus', actualSeconds: 1500, dayKey: '2026-12-25', status: 'completed', countsAsPomodoro: true }
    ];
    // Today (26th) has nothing yet — grace window keeps 2-day run ending yesterday!
    var grace = Analytics.computeSummary(logs, [], 120, '2026-12-26');
    assertEq(grace.currentStreak, 2, 'yesterday grace window preserves streak');
    assertEq(grace.bestStreak, 3, 'bestStreak tracks longer past run');

    // If neither today (27th) nor yesterday (26th) qualifies, currentStreak resets to 0.
    var broken = Analytics.computeSummary(logs, [], 120, '2026-12-27');
    assertEq(broken.currentStreak, 0, 'gap resets currentStreak to 0');
    assertEq(broken.bestStreak, 3, 'bestStreak preserved');

    // Cancelled focus & short Flowtime (<5m) do NOT qualify for streak.
    var nonQual = [
      { phase: 'focus', actualSeconds: 900, dayKey: '2026-12-26', status: 'cancelled', countsAsPomodoro: false },
      { phase: 'focus', actualSeconds: 180, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: false }
    ];
    assertEq(Analytics.computeSummary(nonQual, [], 120, '2026-12-26').currentStreak, 0, 'non-pomodoro logs do not trigger streak');
  });

  test('computes weekly 7-day bars, 70-day heatmap, and snapshotted tag breakdown', function () {
    var logs = [
      { phase: 'focus', actualSeconds: 3600, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: true, taskTag: 'Deep Work' },
      { phase: 'focus', actualSeconds: 1200, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: true, taskTag: 'Reading' },
      { phase: 'focus', actualSeconds: 1200, dayKey: '2026-12-25', status: 'completed', countsAsPomodoro: true, taskTag: '' },
      { phase: 'shortBreak', actualSeconds: 300, dayKey: '2026-12-26', status: 'completed', countsAsPomodoro: false, taskTag: 'Deep Work' }
    ];
    var s = Analytics.computeSummary(logs, [{ kind: 'pause', dayKey: '2026-12-26', atMs: 100 }], 120, '2026-12-26');
    assertEq(s.weekly.length, 7, '7 weekly bars');
    assertEq(s.weekly[6].dayKey, '2026-12-26', 'last bar is today');
    assertEq(s.weekly[6].focusMinutes, 80, 'today bar 80m');
    assertEq(s.heatmap.length, 70, '70 heatmap cells');
    assertEq(s.heatmap[69].level, 3, '80m = heat level 3');
    assertEq(s.todayBreakMinutes, 5, 'break minutes tracked separately');
    assertEq(s.todayInterruptions, 1, 'today interruptions counted');
    assertEq(s.tags[0].tag, 'Deep Work', 'top tag sorted first');
    assertEq(s.tags[0].seconds, 3600, 'break excluded from focus tag breakdown');
    assertEq(s.tags[2].tag, 'Untagged', 'empty tag grouped as Untagged');
  });

  test('shiftDayKey crosses month and year boundaries cleanly', function () {
    assertEq(Analytics.shiftDayKey('2026-01-01', -1), '2025-12-31', 'year boundary back');
    assertEq(Analytics.shiftDayKey('2025-12-31', 1), '2026-01-01', 'year boundary forward');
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

  root.PomodoItTestSuites = root.PomodoItTestSuites || [];
  root.PomodoItTestSuites.push({ suite: 'AnalyticsAggregator', total: tests.length, passed: tests.length - failed, failed: failed, results: results });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nAnalyticsAggregator: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
