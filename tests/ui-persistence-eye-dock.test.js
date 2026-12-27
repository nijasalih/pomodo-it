/* Zero-dependency TDD tests for:
 * 1. Persistent "Pomodo It" brand navbar & cycle dots as a separate entity outside the timer
 *    and floating capsule (side-by-side with compact timer on non-focus tabs; original compact
 *    floating capsule size when minimized).
 * 2. 20-second eye rest sound / vibration completion feedback (AlertAudioService.notifyCue,
 *    GuidedBreak callbacks, and UIController popup eye timer).
 * 3. Floating minimized capsule interactive drag, swing tilt, strict edge-snapping with velocity,
 *    and reset to default resting position on tab switch.
 *
 * Runs in Node.js (`node tests/ui-persistence-eye-dock.test.js`) and via `tests/test-runner.html`.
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

  function stripComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
  }

  function parseRules(rawCss) {
    var css = stripComments(rawCss);
    var rules = [];

    function walk(text, media) {
      var i = 0;
      var len = text.length;
      while (i < len) {
        while (i < len && /\s/.test(text[i])) i++;
        if (i >= len) break;
        var brace = text.indexOf('{', i);
        if (brace === -1) break;
        var header = text.slice(i, brace).trim();
        var depth = 1;
        var j = brace + 1;
        while (j < len && depth > 0) {
          if (text[j] === '{') depth++;
          else if (text[j] === '}') depth--;
          j++;
        }
        var body = text.slice(brace + 1, j - 1);
        if (header.indexOf('@media') === 0) {
          walk(body, header);
        } else if (header.indexOf('@') !== 0) {
          rules.push({ selector: header.replace(/\s+/g, ' '), body: body, media: media || '' });
        }
        i = j;
      }
    }

    walk(css, '');
    return rules;
  }

  function selectorHiddenInRules(rules, targetSelector, targetMedia) {
    var wantMedia = targetMedia || '';
    var hidden = false;
    rules.forEach(function (r) {
      if (r.media !== wantMedia) return;
      var parts = r.selector.split(',').map(function (s) { return s.trim(); });
      if (parts.indexOf(targetSelector) === -1) return;
      if (/display\s*:\s*none/i.test(r.body)) hidden = true;
    });
    return hidden;
  }

  function getDecls(rules, targetSelector, targetMedia) {
    var decls = {};
    var wantMedia = targetMedia || '';
    rules.forEach(function (r) {
      if (r.media !== wantMedia) return;
      var parts = r.selector.split(',').map(function (s) { return s.trim(); });
      if (parts.indexOf(targetSelector) === -1) return;
      r.body.split(';').forEach(function (chunk) {
        var colon = chunk.indexOf(':');
        if (colon === -1) return;
        var prop = chunk.slice(0, colon).trim().toLowerCase();
        var val = chunk.slice(colon + 1).trim();
        if (prop) decls[prop] = val;
      });
    });
    return decls;
  }

  function makeFakeParam(initial) {
    return {
      value: initial || 0,
      setValueAtTime: function (v) { this.value = v; },
      linearRampToValueAtTime: function (v) { this.value = v; },
      exponentialRampToValueAtTime: function (v) { this.value = v; },
      cancelScheduledValues: function () {}
    };
  }

  function makeFakeAudioEnv(opts) {
    var o = opts || {};
    var log = {
      resumed: 0,
      oscillators: 0,
      vibrations: []
    };

    function FakeAudioContext() {
      this.state = 'suspended';
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.destination = { kind: 'destination' };
    }
    FakeAudioContext.prototype.resume = function () {
      this.state = 'running';
      log.resumed += 1;
      return Promise.resolve();
    };
    FakeAudioContext.prototype.close = function () {
      this.state = 'closed';
      return Promise.resolve();
    };
    FakeAudioContext.prototype.createGain = function () {
      return { gain: makeFakeParam(1), connect: function () {}, disconnect: function () {} };
    };
    FakeAudioContext.prototype.createOscillator = function () {
      log.oscillators += 1;
      return {
        type: 'sine',
        frequency: makeFakeParam(440),
        onended: null,
        connect: function () {},
        disconnect: function () {},
        start: function () {},
        stop: function () {}
      };
    };

    var env = {
      AudioContext: o.noAudio ? undefined : FakeAudioContext,
      navigator: o.noVibrate ? {} : {
        vibrate: function (pattern) {
          log.vibrations.push(pattern);
          return true;
        }
      },
      setTimeout: function () { return 1; },
      clearTimeout: function () {},
      setInterval: function () { return 1; },
      clearInterval: function () {}
    };
    return { env: env, log: log };
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  // ---------------------------------------------------------------------------
  // 1. AlertAudioService.notifyCue — 20s eye rest sound and/or vibration cue
  // ---------------------------------------------------------------------------
  test('AlertAudioService.notifyCue plays one-shot chime and vibrates with eye-rest pattern', function () {
    var Audio = isNode ? require('../js/alert-audio-service.js') : root.PomodoIt.AlertAudioService;
    var f = makeFakeAudioEnv();
    var svc = Audio.createInstance(f.env);

    var res = svc.notifyCue({ toneId: 'chime', volume: 0.6, vibrate: true });
    assertEq(res.sound, true, 'notifyCue plays sound when volume > 0');
    assertEq(res.vibrate, true, 'notifyCue fires vibration when enabled');
    assert(f.log.resumed >= 1, 'unlocks suspended AudioContext');
    assert(f.log.oscillators >= 1, 'schedules oscillator voices');
    assertEq(f.log.vibrations.length, 1, 'vibrates once');
    assert(Array.isArray(f.log.vibrations[0]) && f.log.vibrations[0].length === 3, 'uses gentle 3-part eye-rest pulse pattern');
    assertEq(f.log.vibrations[0][0], 180, 'first pulse duration');
    assertEq(f.log.vibrations[0][1], 90, 'pause duration');
    assertEq(f.log.vibrations[0][2], 180, 'second pulse duration');
  });

  test('AlertAudioService.notifyCue still vibrates when muted and skips vibrate when disabled', function () {
    var Audio = isNode ? require('../js/alert-audio-service.js') : root.PomodoIt.AlertAudioService;

    var muted = makeFakeAudioEnv();
    var svcMuted = Audio.createInstance(muted.env);
    var resMuted = svcMuted.notifyCue({ toneId: 'bell', volume: 0, vibrate: true });
    assertEq(resMuted.sound, false, 'muted cue skips sound');
    assertEq(resMuted.vibrate, true, 'muted cue still vibrates');
    assertEq(muted.log.oscillators, 0, 'no oscillators created when volume is 0');
    assertEq(muted.log.vibrations.length, 1, 'vibration still triggers when muted');

    var quietVib = makeFakeAudioEnv();
    var svcQuietVib = Audio.createInstance(quietVib.env);
    var resQuietVib = svcQuietVib.notifyCue({ toneId: 'bell', volume: 0.7, vibrate: false });
    assertEq(resQuietVib.sound, true, 'sound plays when vibrate is off');
    assertEq(resQuietVib.vibrate, false, 'vibration skipped when disabled');
    assertEq(quietVib.log.vibrations.length, 0, 'navigator.vibrate not called when disabled');
  });

  test('AlertAudioService.notifyCue never kills an active repeating alarm', function () {
    var Audio = isNode ? require('../js/alert-audio-service.js') : root.PomodoIt.AlertAudioService;
    var f = makeFakeAudioEnv();
    var svc = Audio.createInstance(f.env);

    svc.startAlarm('focus', { toneId: 'bell', volume: 0.8, repeat: true, vibrate: false });
    var beforeOscs = f.log.oscillators;
    var beforeVibCount = f.log.vibrations.length;
    var res = svc.notifyCue({ toneId: 'chime', volume: 0.5, vibrate: true });
    assertEq(res.sound, true, 'cue plays cleanly');
    assert(f.log.oscillators > beforeOscs, 'adds cue oscillator without cancelling alarm');
    // Stop vibration call (0) must NOT be issued by notifyCue
    var addedVibs = f.log.vibrations.slice(beforeVibCount);
    assertEq(addedVibs.length, 1, 'notifyCue triggers one vibration pulse');
    assert(Array.isArray(addedVibs[0]), 'notifyCue never sends vibrate(0)');
  });

  // ---------------------------------------------------------------------------
  // 2. UIController.computeEdgeSnap — strict edge-only snapping & swing velocity
  // ---------------------------------------------------------------------------
  test('UIController.computeEdgeSnap strictly snaps dropped capsule to viewport edges', function () {
    var UI = isNode ? require('../js/ui-controller.js') : root.PomodoIt.UIController;
    assert(typeof UI.computeEdgeSnap === 'function', 'computeEdgeSnap helper exported');

    var baseOpts = {
      viewportW: 400,
      viewportH: 800,
      panelW: 200,
      panelH: 80,
      margin: 16,
      bottomInset: 76
    };

    // Near left center -> snaps strictly to left edge
    var sLeft = UI.computeEdgeSnap(Object.assign({ x: 35, y: 360, vx: 0, vy: 0 }, baseOpts));
    assertEq(sLeft.edge, 'left', 'snaps to left edge');
    assertEq(sLeft.x, 16, 'x locked strictly to left margin');
    assertEq(sLeft.y, 360, 'y preserved along left edge');

    // Near right center -> snaps strictly to right edge
    var sRight = UI.computeEdgeSnap(Object.assign({ x: 180, y: 360, vx: 0, vy: 0 }, baseOpts));
    assertEq(sRight.edge, 'right', 'snaps to right edge');
    assertEq(sRight.x, 184, 'x locked strictly to right edge (400 - 200 - 16)');

    // Near top -> snaps strictly to top edge
    var sTop = UI.computeEdgeSnap(Object.assign({ x: 100, y: 28, vx: 0, vy: 0 }, baseOpts));
    assertEq(sTop.edge, 'top', 'snaps to top edge');
    assertEq(sTop.y, 16, 'y locked strictly to top margin');

    // Near bottom -> snaps strictly above bottom nav inset
    var sBottom = UI.computeEdgeSnap(Object.assign({ x: 100, y: 630, vx: 0, vy: 0 }, baseOpts));
    assertEq(sBottom.edge, 'bottom', 'snaps to bottom edge');
    assertEq(sBottom.y, 644, 'y locked strictly to bottom edge (800 - 80 - 76)');

    // Center drop with NO velocity -> still strictly on an edge (never stranded in center)
    var sCenter = UI.computeEdgeSnap(Object.assign({ x: 100, y: 320, vx: 0, vy: 0 }, baseOpts));
    assert(
      sCenter.x === 16 || sCenter.x === 184 || sCenter.y === 16 || sCenter.y === 644,
      'never stays stranded in the middle of viewport'
    );

    // Interactive swing flick leftward carries capsule to left edge
    var sSwingLeft = UI.computeEdgeSnap(Object.assign({ x: 160, y: 360, vx: -1.1, vy: 0 }, baseOpts));
    assertEq(sSwingLeft.edge, 'left', 'leftward swing velocity snaps to left edge');
    assertEq(sSwingLeft.x, 16, 'swing lands strictly on left edge');

    // Interactive swing flick upward carries capsule to top edge
    var sSwingUp = UI.computeEdgeSnap(Object.assign({ x: 100, y: 120, vx: 0, vy: -1.2 }, baseOpts));
    assertEq(sSwingUp.edge, 'top', 'upward swing velocity snaps to top edge');
    assertEq(sSwingUp.y, 16, 'swing lands strictly on top edge');

    // Out-of-bounds drop is clamped strictly inside safe edge bounds
    var sClamp = UI.computeEdgeSnap(Object.assign({ x: -120, y: 2000, vx: -2, vy: 2 }, baseOpts));
    assert(sClamp.x >= 16 && sClamp.x <= 184, 'x clamped inside viewport');
    assert(sClamp.y >= 16 && sClamp.y <= 644, 'y clamped above bottom nav');
  });

  // ---------------------------------------------------------------------------
  // 3. CSS invariants: standalone persistent navbar + side-by-side top row + original floating dock
  // ---------------------------------------------------------------------------
  if (isNode) {
    test('CSS keeps standalone brand-bar navbar visible on all tabs and restores original compact floating capsule', function () {
      var fs = require('fs');
      var path = require('path');
      var css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
      var rules = parseRules(css);

      // Brand bar is never hidden in minimized or non-focus tab states
      assertEq(
        selectorHiddenInRules(rules, '.shell[data-focus-bar="minimized"] .brand-bar', ''),
        false,
        'minimized state must keep standalone .brand-bar navbar visible'
      );
      ['tasks', 'stats', 'settings'].forEach(function (page) {
        assertEq(
          selectorHiddenInRules(rules, '.shell[data-page="' + page + '"]:not([data-focus-bar="minimized"]) .brand-bar', ''),
          false,
          page + ' tab must keep .brand-bar visible'
        );
        var topRow = getDecls(rules, '.shell[data-page="' + page + '"]:not([data-focus-bar="minimized"]) .app-top-row', '');
        assertEq(topRow['flex-direction'], 'row', page + ' top row places logo beside shrunk timer');
      });

      // Minimized floating capsule is restored to its original single-row compact size
      var minPanel = getDecls(rules, '.shell[data-focus-bar="minimized"] .top-panel', '');
      assertEq(minPanel['touch-action'], 'none', 'minimized capsule uses touch-action: none for smooth drag');
      assertEq(minPanel['flex-direction'], 'row', 'minimized capsule stays single-row on mobile');
      assertEq(minPanel['flex-wrap'], 'nowrap', 'minimized capsule does not wrap logo inside itself');
      assertEq(minPanel['gap'], 'var(--space-3)', 'minimized capsule keeps original gap');

      // Zero hardcoded colors outside palette blocks
      var stripped = css.replace(/(?::root,\s*)?\[data-palette="[^"]+"\]\s*\{[^}]+\}/g, '');
      var hc = stripped.match(/(#[0-9a-f]{3,8}|rgba?\([^)]+\))/gi) || [];
      assertEq(hc.length, 0, 'hardcoded colors outside palettes: ' + hc.join(', '));
    });

    test('sw.js bumps cache version past v8 for navbar separation update', function () {
      var fs = require('fs');
      var path = require('path');
      var sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
      assert(sw.indexOf('pomodo-it-cache-v7') === -1, 'cache version must be bumped past v7');
      assert(sw.indexOf('pomodo-it-cache-v8') === -1, 'cache version must be bumped past v8');
    });
  }

  // ---------------------------------------------------------------------------
  // 4. DOM behavioral tests (Browser test-runner.html)
  // ---------------------------------------------------------------------------
  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    test('GuidedBreak invokes onEyeStart on click and onEyeComplete once after 20s', function () {
      var Guided = isNode ? require('../js/guided-break.js') : root.PomodoIt.GuidedBreak;
      var savedNow = Date.now;
      var savedSetInterval = window.setInterval;
      var savedClearInterval = window.clearInterval;
      var nowMs = 1000000;
      var intervalCb = null;
      var startCalls = 0;
      var completeCalls = 0;

      Date.now = function () { return nowMs; };
      window.setInterval = function (cb) { intervalCb = cb; return 99; };
      window.clearInterval = function () { intervalCb = null; };

      var el = document.createElement('div');
      document.body.appendChild(el);
      var handle = null;
      try {
        handle = Guided.mount(el, {
          onEyeStart: function () { startCalls += 1; },
          onEyeComplete: function () { completeCalls += 1; }
        });
        el.querySelector('[data-eye-start]').click();
        assertEq(startCalls, 1, 'calls onEyeStart on Start 20s click');
        assertEq(completeCalls, 0, 'does not complete immediately');

        nowMs += 19000;
        if (intervalCb) intervalCb();
        assertEq(completeCalls, 0, 'still running at 19s');

        nowMs += 1000;
        if (intervalCb) intervalCb();
        assertEq(completeCalls, 1, 'fires onEyeComplete at 20s');

        // Additional ticks must not re-fire
        nowMs += 5000;
        if (intervalCb) intervalCb();
        assertEq(completeCalls, 1, 'fires only once per 20s cycle');
      } finally {
        if (handle) handle.destroy();
        if (el.parentNode) el.parentNode.removeChild(el);
        Date.now = savedNow;
        window.setInterval = savedSetInterval;
        window.clearInterval = savedClearInterval;
      }
    });

    test('UIController triggers notifyCue after 20s popup eye timer and resets dock position on tab switch', function () {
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
      var savedNotifyCue = Audio.notifyCue;
      var savedNow = Date.now;
      var cueCalls = [];
      var nowMs = Date.UTC(2026, 11, 27, 10, 0, 0);
      var data = Store.createDefaultData('2026-12-27');

      Date.now = function () { return nowMs; };
      Store.load = function () { return JSON.parse(JSON.stringify(data)); };
      Store.save = function (d) { data = JSON.parse(JSON.stringify(d)); return true; };
      Audio.isFileProtocol = function () { return true; };
      Audio.unlock = function () {};
      Audio.destroy = function () {};
      Audio.setWakeLock = function () { return Promise.resolve(false); };
      Audio.notifyCue = function (opts) { cueCalls.push(opts); return { sound: true, vibrate: true }; };

      var mountEl = document.createElement('div');
      document.body.appendChild(mountEl);
      var unmount = null;
      try {
        unmount = UI.mount(mountEl);

        // 1. Trigger eye care preview pop-up and run its 20s mini timer
        mountEl.querySelector('[data-preview-eye]').click();
        mountEl.querySelector('[data-prompt-eye-start]').click();
        nowMs += 20000;
        window.dispatchEvent(new Event('focus'));
        assertEq(cueCalls.length, 1, 'triggers sound/vibration cue when 20s eye timer finishes');
        assertEq(cueCalls[0].vibrate, data.settings.vibrate, 'respects vibrate setting');

        // 2. Simulate minimized dock moved to left edge, then switch tabs -> resets to default
        var shell = mountEl.querySelector('.shell');
        var panel = mountEl.querySelector('.top-panel');
        shell.setAttribute('data-dock-edge', 'left');
        panel.style.transform = 'translate3d(-120px, -40px, 0)';

        mountEl.querySelector('[data-nav-page="tasks"]').click();
        assertEq(shell.getAttribute('data-dock-edge'), null, 'tab switch clears moved dock edge');
        assertEq(panel.style.transform, '', 'tab switch resets dock transform back to default position');

        // Brand navbar is a separate entity outside the timer/floating capsule across all tabs
        var topRow = mountEl.querySelector('[data-top-row]');
        var brandBar = mountEl.querySelector('[data-brand-bar]');
        var slot = mountEl.querySelector('[data-focus-bar-slot]');
        assert(Boolean(topRow), 'app-top-row container present');
        assert(Boolean(brandBar), 'standalone brand-bar navbar present');
        assertEq(panel.contains(brandBar), false, 'brand-bar is NOT inside floating .top-panel');
        assertEq(slot.contains(brandBar), false, 'brand-bar is NOT inside .focus-bar-slot');
        assert(topRow.contains(brandBar), 'brand-bar lives inside app-top-row');
        assert(topRow.contains(slot), 'focus-bar-slot lives beside brand-bar in app-top-row');
        assert(Boolean(brandBar.querySelector('.brand-name')), 'brand name persists on tasks tab');
        assert(Boolean(brandBar.querySelector('.cycle-dots')), 'cycle dots persist on tasks tab');
      } finally {
        if (typeof unmount === 'function') unmount();
        if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl);
        Store.load = savedLoad;
        Store.save = savedSave;
        Audio.isFileProtocol = savedIsFile;
        Audio.unlock = savedUnlock;
        Audio.destroy = savedDestroy;
        Audio.setWakeLock = savedWake;
        Audio.notifyCue = savedNotifyCue;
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
    suite: 'UiPersistenceEyeDock',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nUiPersistenceEyeDock: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
