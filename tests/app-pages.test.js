/* Zero-dependency integration & persistence tests for the 4-page app revamp.
 * Verifies StoreRepository backward compatibility with legacy v1 records,
 * hydrationLogs/wellnessLogs/reminders persistence, AnalyticsAggregator wellness
 * summaries, and UIController multi-page navigation + hydration gesture storage.
 * Runs in Node.js (`node pomodo-it/tests/app-pages.test.js`) and via `test-runner.html`.
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';

  function assert(cond, msg) {
    if (!cond) throw new Error('Assertion failed: ' + (msg || ''));
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  function makeMemoryStorage(initialMap) {
    var map = Object.assign({}, initialMap || {});
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem: function (k, v) { map[k] = String(v); },
      removeItem: function (k) { delete map[k]; }
    };
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  test('StoreRepository keeps legacy v1 data intact and defaults reminders + wellness logs', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var legacy = {
      schemaVersion: 1,
      settings: {
        presetId: 'deep',
        goalMinutes: 150,
        hydrationTarget: 10
      },
      tasks: [{ id: 't1', title: 'Write docs', tag: 'Docs', estPomos: 2, actualPomos: 1, completed: false, createdAtMs: 100 }],
      activeTaskId: 't1',
      hydration: { dayKey: '2026-12-27', cups: 4 },
      interruptionLogs: [],
      timer: null,
      sessionLogs: []
    };
    var storage = makeMemoryStorage();
    storage.setItem(Store.STORAGE_KEY, JSON.stringify(legacy));

    var loaded = Store.load(storage);
    assertEq(loaded.settings.presetId, 'deep', 'preserves legacy preset');
    assertEq(loaded.settings.goalMinutes, 150, 'preserves legacy goal');
    assertEq(loaded.hydration.cups, 4, 'preserves legacy hydration cups');
    assertEq(loaded.tasks.length, 1, 'preserves legacy tasks');
    assert(loaded.settings.reminders && loaded.settings.reminders.hydrationEnabled === true, 'defaults reminders.hydrationEnabled');
    assertEq(loaded.settings.reminders.hydrationIntervalMin, 15, 'defaults hydration interval');
    assertEq(loaded.settings.reminders.eyeStrainIntervalMin, 20, 'defaults eye strain interval');
    assert(Array.isArray(loaded.hydrationLogs) && loaded.hydrationLogs.length === 0, 'defaults hydrationLogs array');
    assert(Array.isArray(loaded.wellnessLogs) && loaded.wellnessLogs.length === 0, 'defaults wellnessLogs array');
  });

  test('StoreRepository persists hydrationLogs, wellnessLogs, and reminder settings cleanly', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var storage = makeMemoryStorage();
    var data = Store.createDefaultData('2026-12-27');
    data.settings.reminders.hydrationIntervalMin = 25;
    data.settings.reminders.eyeStrainEnabled = false;
    data.hydrationLogs.push({ id: 'h1', atMs: 1700000000000, dayKey: '2026-12-27', response: 'yes', source: 'prompt', cupsAfter: 1 });
    data.wellnessLogs.push({ id: 'w1', atMs: 1700000100000, dayKey: '2026-12-27', kind: 'eye_rest', response: 'done', detail: '20-20-20' });

    assertEq(Store.save(data, storage), true, 'save succeeds');
    var loaded = Store.load(storage);
    assertEq(loaded.settings.reminders.hydrationIntervalMin, 25, 'hydrationIntervalMin persisted');
    assertEq(loaded.settings.reminders.eyeStrainEnabled, false, 'eyeStrainEnabled persisted');
    assertEq(loaded.hydrationLogs.length, 1, 'hydrationLogs persisted');
    assertEq(loaded.hydrationLogs[0].response, 'yes', 'hydration response persisted');
    assertEq(loaded.wellnessLogs.length, 1, 'wellnessLogs persisted');
    assertEq(loaded.wellnessLogs[0].kind, 'eye_rest', 'wellness kind persisted');
  });

  test('AnalyticsAggregator summarizes hydration and wellness logs for today', function () {
    var Analytics = isNode ? require('../js/analytics-aggregator.js') : root.PomodoIt.AnalyticsAggregator;
    var summary = Analytics.computeSummary(
      [],
      [],
      120,
      '2026-12-27',
      [
        { id: 'h1', atMs: 1000, dayKey: '2026-12-27', response: 'yes', cupsAfter: 1 },
        { id: 'h2', atMs: 2000, dayKey: '2026-12-27', response: 'snooze', cupsAfter: 1 },
        { id: 'h3', atMs: 3000, dayKey: '2026-12-27', response: 'yes', cupsAfter: 2 },
        { id: 'h4', atMs: 4000, dayKey: '2026-12-26', response: 'yes', cupsAfter: 3 }
      ],
      [
        { id: 'w1', atMs: 1000, dayKey: '2026-12-27', kind: 'eye_rest', response: 'done' },
        { id: 'w2', atMs: 2000, dayKey: '2026-12-27', kind: 'stretch', response: 'done', detail: 'Neck Roll' },
        { id: 'w3', atMs: 3000, dayKey: '2026-12-27', kind: 'breathing', response: 'done', detail: 'Box 4-4-4-4' }
      ]
    );
    assert(summary.wellness, 'wellness object present');
    assertEq(summary.wellness.todayHydrationYes, 2, 'counts today yes hydration');
    assertEq(summary.wellness.todayHydrationSnoozed, 1, 'counts today snooze hydration');
    assertEq(summary.wellness.lastHydrationAtMs, 3000, 'tracks latest hydration timestamp');
    assertEq(summary.wellness.todayEyeRests, 1, 'counts today eye rests');
    assertEq(summary.wellness.todayStretches, 1, 'counts today stretches');
    assertEq(summary.wellness.todayBreathings, 1, 'counts today breathings');
  });

  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    test('UIController routes between 4 pages and logs hydration yes gesture from popup', function () {
      var Engine = isNode ? require('../js/timer-engine.js') : root.PomodoIt.TimerEngine;
      var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
      var Audio = isNode ? require('../js/alert-audio-service.js') : root.PomodoIt.AlertAudioService;
      var Guided = isNode ? require('../js/guided-break.js') : root.PomodoIt.GuidedBreak;
      var Analytics = isNode ? require('../js/analytics-aggregator.js') : root.PomodoIt.AnalyticsAggregator;
      var PromptEngine = isNode ? require('../js/prompt-engine.js') : root.PomodoIt.PromptEngine;
      var UI = isNode ? require('../js/ui-controller.js') : root.PomodoIt.UIController;

      var prevNS = root.PomodoIt;
      root.PomodoIt = {
        TimerEngine: Engine,
        StoreRepository: Store,
        AlertAudioService: Audio,
        GuidedBreak: Guided,
        AnalyticsAggregator: Analytics,
        PromptEngine: PromptEngine,
        UIController: UI
      };

      var savedLoad = Store.load;
      var savedSave = Store.save;
      var savedIsFile = Audio.isFileProtocol;
      var savedUnlock = Audio.unlock;
      var savedDestroy = Audio.destroy;
      var savedWake = Audio.setWakeLock;
      var savedNow = Date.now;
      var startMs = Date.UTC(2026, 11, 27, 9, 0, 0);
      var currentNow = startMs;
      Date.now = function () { return currentNow; };

      var data = Store.createDefaultData('2026-12-27');
      data.timer = Engine.dispatch(Engine.createInitialState(), { type: 'START' }, startMs).state;
      data.settings.reminders.taskNudgeEnabled = false;
      data.settings.reminders.ambientNudgeEnabled = false;

      Store.load = function () { return JSON.parse(JSON.stringify(data)); };
      Store.save = function (d) { data = JSON.parse(JSON.stringify(d)); return true; };
      Audio.isFileProtocol = function () { return true; };
      Audio.unlock = function () {};
      Audio.destroy = function () {};
      Audio.setWakeLock = function () { return Promise.resolve(false); };

      var mountEl = document.createElement('div');
      document.body.appendChild(mountEl);
      var unmount = null;
      try {
        unmount = UI.mount(mountEl);
        var shell = mountEl.querySelector('.shell');
        assertEq(shell.getAttribute('data-page'), 'focus', 'boots on focus page');

        // Navigate across 4 tabs
        mountEl.querySelector('[data-nav-page="tasks"]').click();
        assertEq(shell.getAttribute('data-page'), 'tasks', 'switches to tasks page');
        mountEl.querySelector('[data-nav-page="stats"]').click();
        assertEq(shell.getAttribute('data-page'), 'stats', 'switches to stats page');
        mountEl.querySelector('[data-nav-page="settings"]').click();
        assertEq(shell.getAttribute('data-page'), 'settings', 'switches to settings page');
        mountEl.querySelector('[data-nav-page="focus"]').click();
        assertEq(shell.getAttribute('data-page'), 'focus', 'switches back to focus page');

        // Trigger hydration prompt at 15m via focus event
        currentNow = startMs + 15 * 60 * 1000;
        window.dispatchEvent(new Event('focus'));

        var card = mountEl.querySelector('[data-prompt-card]');
        assertEq(card.hidden, false, 'hydration prompt card appears during session');
        assertEq(card.getAttribute('data-prompt-type'), 'hydration', 'prompt card is hydration');

        // Click "Yes, drank water"
        mountEl.querySelector('[data-prompt-accept]').click();
        assertEq(card.hidden, true, 'prompt card hides after yes');
        assertEq(data.hydration.cups, 1, 'hydration cup incremented');
        assertEq(data.hydrationLogs.length, 1, 'hydration gesture stored');
        assertEq(data.hydrationLogs[0].response, 'yes', 'stored yes response');
      } finally {
        if (typeof unmount === 'function') unmount();
        if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl);
        Store.load = savedLoad;
        Store.save = savedSave;
        Audio.isFileProtocol = savedIsFile;
        Audio.unlock = savedUnlock;
        Audio.destroy = savedDestroy;
        Audio.setWakeLock = savedWake;
        Date.now = savedNow;
        root.PomodoIt = prevNS;
      }
    });
  }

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
    suite: 'AppPages',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nAppPages: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
