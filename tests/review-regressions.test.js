/* Zero-dependency behavioral regression tests for the 6 blocking code-review points.
 * Runs in Node.js (vm + fs for sw.js tests; DOM-free stub for UIController tests)
 * and in browsers via tests/test-runner.html (UIController tests; sw.js tests require Node).
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  // Minimal DOM element/document harness for Node (when real document is unavailable).
  function createStubEl(tag) {
    var listeners = {};
    var attrs = {};
    var children = [];
    var el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      textContent: '',
      className: '',
      offsetHeight: 0,
      style: { setProperty: function () {} },
      classList: {
        _set: {},
        add: function (c) { this._set[c] = true; },
        remove: function (c) { delete this._set[c]; },
        toggle: function (c, force) { if (force === undefined ? !this._set[c] : force) this._set[c] = true; else delete this._set[c]; },
        contains: function (c) { return Boolean(this._set[c]); }
      },
      setAttribute: function (k, v) { attrs[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      removeAttribute: function (k) { delete attrs[k]; },
      addEventListener: function (type, fn) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      removeEventListener: function (type, fn) {
        if (!listeners[type]) return;
        listeners[type] = listeners[type].filter(function (f) { return f !== fn; });
      },
      dispatchEvent: function (ev) {
        var list = (listeners[ev && ev.type] || []).slice();
        for (var i = 0; i < list.length; i++) list[i](ev);
      },
      appendChild: function (child) { children.push(child); return child; },
      focus: function () {},
      blur: function () {},
      getBoundingClientRect: function () { return { height: 200, width: 360, top: 0, left: 0 }; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; }
    };
    return el;
  }

  function withUiHarness(opts, fn) {
    var Engine = isNode ? require('../js/timer-engine.js') : root.PomodoIt.TimerEngine;
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var Audio = isNode ? require('../js/alert-audio-service.js') : root.PomodoIt.AlertAudioService;
    var Guided = isNode ? require('../js/guided-break.js') : root.PomodoIt.GuidedBreak;
    var Analytics = isNode ? require('../js/analytics-aggregator.js') : root.PomodoIt.AnalyticsAggregator;
    var UI = isNode ? require('../js/ui-controller.js') : root.PomodoIt.UIController;

    var prevNS = root.PomodoIt;
    root.PomodoIt = {
      TimerEngine: Engine,
      StoreRepository: Store,
      AlertAudioService: Audio,
      GuidedBreak: Guided,
      AnalyticsAggregator: Analytics,
      UIController: UI
    };

    var savedLoad = Store.load;
    var savedSave = Store.save;
    var savedResetDay = Store.resetDayIfNeeded;
    var savedStartAlarm = Audio.startAlarm;
    var savedNotify = Audio.notifyPhaseEnd;
    var savedSetWakeLock = Audio.setWakeLock;
    var savedIsFile = Audio.isFileProtocol;
    var savedUnlock = Audio.unlock;
    var savedDestroy = Audio.destroy;
    var savedSetInterval = root.setInterval;
    var savedClearInterval = root.clearInterval;
    var savedDateNow = Date.now;
    var savedGuidedMount = Guided.mount;
    var savedDocument = root.document;
    var savedWindow = root.window;

    var calls = {
      startAlarm: [],
      notifyPhaseEnd: [],
      setWakeLock: [],
      resetDayIfNeeded: 0,
      saveAttempts: 0,
      syncHydration: 0,
      tickFn: null
    };

    var currentNow = opts.nowMs || Date.UTC(2026, 11, 26, 10, 0, 0);
    Date.now = function () { return currentNow; };

    var storeData = opts.data || Store.createDefaultData();
    var saveResult = opts.saveResult === undefined ? true : opts.saveResult;

    Store.load = function () { return JSON.parse(JSON.stringify(storeData)); };
    Store.save = function (d) {
      calls.saveAttempts += 1;
      storeData = JSON.parse(JSON.stringify(d));
      return typeof saveResult === 'function' ? saveResult(calls.saveAttempts) : saveResult;
    };
    Store.resetDayIfNeeded = function (d, dayKey) {
      calls.resetDayIfNeeded += 1;
      return savedResetDay.call(Store, d, dayKey);
    };

    Audio.startAlarm = function (phase, o) { calls.startAlarm.push({ phase: phase, opts: o }); };
    Audio.notifyPhaseEnd = function (phase, nextPhase) { calls.notifyPhaseEnd.push({ phase: phase, nextPhase: nextPhase }); };
    Audio.setWakeLock = function (enabled) { calls.setWakeLock.push(Boolean(enabled)); return Promise.resolve(false); };
    Audio.isFileProtocol = function () { return true; };
    Audio.unlock = function () {};
    Audio.destroy = function () {};

    Guided.mount = function () {
      return {
        setBreakActive: function () {},
        syncHydration: function () { calls.syncHydration += 1; },
        destroy: function () {}
      };
    };

    root.setInterval = function (cb) { calls.tickFn = cb; return 42; };
    root.clearInterval = function () {};
    if (typeof savedWindow === 'undefined') {
      root.window = {
        addEventListener: function () {},
        removeEventListener: function () {},
        setInterval: root.setInterval,
        clearInterval: root.clearInterval,
        location: { search: '', pathname: '/', hash: '', protocol: 'file:' },
        history: { replaceState: function () {} }
      };
    }

    var useRealDom = typeof savedDocument !== 'undefined' && savedDocument && typeof savedDocument.createElement === 'function';
    var dispatchChange = function (target) {
      if (useRealDom && typeof Event === 'function') {
        target.dispatchEvent(new Event('change'));
      } else {
        target.dispatchEvent({ type: 'change' });
      }
    };
    var mountEl;
    var elMap = {};
    if (useRealDom) {
      mountEl = savedDocument.createElement('div');
    } else {
      mountEl = createStubEl('div');
      var queryCache = {};
      mountEl.querySelector = function (sel) {
        if (!queryCache[sel]) {
          queryCache[sel] = createStubEl('div');
          elMap[sel] = queryCache[sel];
        }
        return queryCache[sel];
      };
      mountEl.querySelectorAll = function () { return []; };
      root.document = {
        visibilityState: 'visible',
        title: '',
        documentElement: createStubEl('html'),
        querySelector: function () { return null; },
        addEventListener: function () {},
        removeEventListener: function () {},
        activeElement: null
      };
    }

    var unmount = null;
    try {
      unmount = UI.mount(mountEl);
      var q = function (sel) {
        return useRealDom ? mountEl.querySelector(sel) : (elMap[sel] || mountEl.querySelector(sel));
      };
      fn({
        calls: calls,
        getData: function () { return storeData; },
        setNow: function (ms) { currentNow = ms; },
        setSaveResult: function (val) { saveResult = val; },
        q: q,
        dispatchChange: dispatchChange,
        tick: function () { if (calls.tickFn) calls.tickFn(); }
      });
    } finally {
      if (typeof unmount === 'function') unmount();
      Store.load = savedLoad;
      Store.save = savedSave;
      Store.resetDayIfNeeded = savedResetDay;
      Audio.startAlarm = savedStartAlarm;
      Audio.notifyPhaseEnd = savedNotify;
      Audio.setWakeLock = savedSetWakeLock;
      Audio.isFileProtocol = savedIsFile;
      Audio.unlock = savedUnlock;
      Audio.destroy = savedDestroy;
      Guided.mount = savedGuidedMount;
      root.setInterval = savedSetInterval;
      root.clearInterval = savedClearInterval;
      Date.now = savedDateNow;
      root.document = savedDocument;
      if (typeof savedWindow === 'undefined') delete root.window; else root.window = savedWindow;
      root.PomodoIt = prevNS;
    }
  }

  function loadSwHarness(opts) {
    var fs = require('fs');
    var path = require('path');
    var vm = require('vm');
    var swPath = path.join(__dirname, '..', 'sw.js');
    var code = fs.readFileSync(swPath, 'utf8');

    var listeners = {};
    var openedUrls = [];
    var postedMessages = [];
    var skipWaitingCalls = 0;

    var sandbox = {
      self: {
        location: { origin: 'https://example.com' },
        registration: { scope: 'https://example.com/pomodo-it/' },
        addEventListener: function (type, handler) { listeners[type] = handler; },
        skipWaiting: function () { skipWaitingCalls += 1; return Promise.resolve(); },
        clients: {
          claim: function () { return Promise.resolve(); },
          matchAll: function () { return Promise.resolve([]); },
          openWindow: function (url) {
            openedUrls.push(url);
            return Promise.resolve({
              postMessage: function (msg) { postedMessages.push(msg); }
            });
          }
        }
      },
      caches: {
        open: function () {
          return Promise.resolve({
            add: opts.cacheAdd || function () { return Promise.resolve(); },
            addAll: opts.cacheAddAll || function () { return Promise.resolve(); }
          });
        },
        keys: function () { return Promise.resolve([]); },
        delete: function () { return Promise.resolve(true); },
        match: function () { return Promise.resolve(undefined); }
      },
      fetch: function () { return Promise.reject(new Error('offline')); },
      URL: URL,
      Response: typeof Response === 'function' ? Response : function (b, init) { this.body = b; this.status = init && init.status; },
      Promise: Promise,
      encodeURIComponent: encodeURIComponent
    };

    vm.runInNewContext(code, sandbox, { filename: 'sw.js' });
    return {
      listeners: listeners,
      openedUrls: openedUrls,
      postedMessages: postedMessages,
      getSkipWaitingCalls: function () { return skipWaitingCalls; }
    };
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  test('bootTick triggers alarm and notification when reloading past phase end', function () {
    var Engine = isNode ? require('../js/timer-engine.js') : root.PomodoIt.TimerEngine;
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var startMs = Date.UTC(2026, 11, 26, 10, 0, 0);
    var overdueMs = startMs + 26 * 60 * 1000;

    var data = Store.createDefaultData();
    var running = Engine.dispatch(Engine.createInitialState(), { type: 'START' }, startMs).state;
    data.timer = running;

    withUiHarness({ data: data, nowMs: overdueMs }, function (h) {
      assertEq(h.calls.startAlarm.length, 1, 'alarm should fire on overdue reload');
      assertEq(h.calls.startAlarm[0].phase, 'focus', 'alarm phase should be focus');
      assertEq(h.calls.notifyPhaseEnd.length, 1, 'notification should fire on overdue reload');
    });
  });

  test('editing Goal or Water cups saves without forcing Custom preset', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var data = Store.createDefaultData();
    data.settings.presetId = 'classic';
    data.settings.goalMinutes = 120;
    data.settings.hydrationTarget = 8;

    withUiHarness({ data: data }, function (h) {
      var goalInput = h.q('[data-cfg-goal]');
      goalInput.value = '180';
      h.dispatchChange(goalInput);
      assertEq(h.getData().settings.goalMinutes, 180, 'goalMinutes updated');
      assertEq(h.getData().settings.presetId, 'classic', 'presetId remains classic');

      var hydroInput = h.q('[data-cfg-hydration]');
      hydroInput.value = '10';
      h.dispatchChange(hydroInput);
      assertEq(h.getData().settings.hydrationTarget, 10, 'hydrationTarget updated');
      assertEq(h.getData().settings.presetId, 'classic', 'presetId still remains classic');
      assert(h.calls.syncHydration >= 1, 'guided hydration view synced');
    });
  });

  test('TICK loop deduplicates Wake Lock calls and skips redundant same-day resets', function () {
    var Engine = isNode ? require('../js/timer-engine.js') : root.PomodoIt.TimerEngine;
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var startMs = Date.UTC(2026, 11, 26, 10, 0, 0);
    var data = Store.createDefaultData();
    data.settings.wakeLock = true;
    data.timer = Engine.dispatch(Engine.createInitialState(), { type: 'START' }, startMs).state;

    withUiHarness({ data: data, nowMs: startMs + 1000 }, function (h) {
      var wakeCallsAfterMount = h.calls.setWakeLock.length;
      var resetCallsAfterMount = h.calls.resetDayIfNeeded;

      for (var i = 0; i < 8; i++) {
        h.setNow(startMs + 1000 + (i + 1) * 250);
        h.tick();
      }

      assertEq(h.calls.setWakeLock.length, wakeCallsAfterMount, 'setWakeLock not spammed during unchanged running ticks');
      assertEq(h.calls.resetDayIfNeeded, resetCallsAfterMount, 'resetDayIfNeeded skipped when calendar day unchanged');
    });
  });

  test('persist failure surfaces storage warning banner and clears after recovery', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var data = Store.createDefaultData();

    withUiHarness({ data: data, saveResult: false }, function (h) {
      var goalInput = h.q('[data-cfg-goal]');
      goalInput.value = '90';
      h.dispatchChange(goalInput);

      var warning = h.q('[data-storage-warning]');
      assertEq(warning.hidden, false, 'storage warning shown when Store.save returns false');

      h.setSaveResult(true);
      goalInput.value = '100';
      h.dispatchChange(goalInput);
      assertEq(warning.hidden, true, 'storage warning hidden once Store.save succeeds');
    });
  });

  if (isNode) {
    test('sw.js cold-start extend5 uses query parameter without duplicate postMessage', function () {
      var sw = loadSwHarness({});
      var waitPromise = null;
      sw.listeners.notificationclick({
        action: 'extend5',
        notification: { close: function () {} },
        waitUntil: function (p) { waitPromise = p; }
      });
      return waitPromise.then(function () {
        assertEq(sw.openedUrls.length, 1, 'opens one window');
        assert(sw.openedUrls[0].indexOf('sw_action=extend5') !== -1, 'query carries sw_action=extend5');
        assertEq(sw.postedMessages.length, 0, 'must not also postMessage on cold start');
      });
    });

    test('sw.js install fails instead of skipping waiting when shell caching fails', function () {
      var sw = loadSwHarness({
        cacheAdd: function () { return Promise.reject(new Error('404')); },
        cacheAddAll: function () { return Promise.reject(new Error('404')); }
      });
      var waitPromise = null;
      sw.listeners.install({
        waitUntil: function (p) { waitPromise = p; }
      });
      return waitPromise.then(
        function () { throw new Error('install promise should have rejected'); },
        function () {
          assertEq(sw.getSkipWaitingCalls(), 0, 'skipWaiting must not run after failed cache install');
        }
      );
    });
  }

  function runAll() {
    var results = [];
    var failed = 0;

    function runNext(idx) {
      if (idx >= tests.length) {
        root.PomodoItTestSuites = root.PomodoItTestSuites || [];
        root.PomodoItTestSuites.push({
          suite: 'ReviewRegressions',
          total: tests.length,
          passed: tests.length - failed,
          failed: failed,
          results: results
        });
        if (isNode) {
          results.forEach(function (r) {
            console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
          });
          console.log('\nReviewRegressions: ' + (tests.length - failed) + '/' + tests.length + ' passed');
          if (failed > 0) process.exit(1);
        }
        return;
      }

      var t = tests[idx];
      try {
        var ret = t.fn();
        if (ret && typeof ret.then === 'function') {
          ret.then(
            function () {
              results.push({ name: t.name, ok: true });
              runNext(idx + 1);
            },
            function (err) {
              failed++;
              results.push({ name: t.name, ok: false, error: err && err.message ? err.message : String(err) });
              runNext(idx + 1);
            }
          );
          return;
        }
        results.push({ name: t.name, ok: true });
      } catch (err) {
        failed++;
        results.push({ name: t.name, ok: false, error: err && err.message ? err.message : String(err) });
      }
      runNext(idx + 1);
    }

    runNext(0);
  }

  runAll();
})(typeof window !== 'undefined' ? window : globalThis);
