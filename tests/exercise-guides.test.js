/* Zero-dependency TDD tests for themeable 2x2 exercise guide sprite animations.
 * Verifies:
 * 1. All 8 stretches in GuidedBreak define unique ids and matching sprite paths.
 * 2. All 8 sprite JPG assets exist in icons/exercises/ and are cached in sw.js (v10+).
 * 3. CSS defines dark + light monotone theme-tint tokens, 4-frame steps(1,end) GPU translate3d
 *    cropping keyframes, and reduced-motion static icon fallback.
 * 4. DOM behavior: exercise guide is hidden by default and shown only when user clicks
 *    "Show guide" in both GuidedBreak and the breakExercise contextual popup.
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

  var EXPECTED_IDS = [
    'neck-roll',
    'shoulder-shrugs',
    'wrist-stretch',
    'spinal-twist',
    'chest-opener',
    'posture-reset',
    'calf-stretch',
    'upper-back-reach'
  ];

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  test('GuidedBreak.STRETCH_PROMPTS defines unique ids and matching sprite paths for all 8 exercises', function () {
    var Guided = isNode ? require('../js/guided-break.js') : root.PomodoIt.GuidedBreak;
    assertEq(Guided.STRETCH_PROMPTS.length, 8, '8 curated stretch prompts');

    var seen = {};
    Guided.STRETCH_PROMPTS.forEach(function (p, i) {
      assert(typeof p.id === 'string' && p.id.length > 0, 'prompt ' + i + ' has id');
      assert(!seen[p.id], 'unique id: ' + p.id);
      seen[p.id] = true;
      assertEq(p.sprite, './icons/exercises/' + p.id + '.jpg', 'sprite path matches id for ' + p.id);
    });

    EXPECTED_IDS.forEach(function (id) {
      assert(seen[id], 'expected stretch id present: ' + id);
    });
  });

  test('PromptEngine.buildPrompt preserves stretch id and sprite for breakExercise notifications', function () {
    var Prompt = isNode ? require('../js/prompt-engine.js') : root.PomodoIt.PromptEngine;
    var Guided = isNode ? require('../js/guided-break.js') : root.PomodoIt.GuidedBreak;

    var defaultPrompt = Prompt.buildPrompt('breakExercise', { phase: 'shortBreak', breakIndex: 0, nowMs: 1000 });
    assert(defaultPrompt && defaultPrompt.stretch, 'builds breakExercise prompt');
    assert(typeof defaultPrompt.stretch.id === 'string' && defaultPrompt.stretch.id.length > 0, 'preserves default stretch id');
    assertEq(defaultPrompt.stretch.sprite, './icons/exercises/' + defaultPrompt.stretch.id + '.jpg', 'preserves default stretch sprite');

    for (var i = 0; i < Guided.STRETCH_PROMPTS.length; i++) {
      var expected = Guided.STRETCH_PROMPTS[i];
      var p = Prompt.buildPrompt('breakExercise', {
        phase: i % 2 === 0 ? 'shortBreak' : 'longBreak',
        breakIndex: i,
        stretches: Guided.STRETCH_PROMPTS,
        nowMs: 2000 + i
      });
      assertEq(p.stretch.id, expected.id, 'preserves stretch id at index ' + i);
      assertEq(p.stretch.sprite, expected.sprite, 'preserves stretch sprite at index ' + i);
    }
  });

  if (isNode) {
    test('all 8 exercise sprite JPG files exist and sw.js caches them past v10', function () {
      var fs = require('fs');
      var path = require('path');
      var sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

      assert(sw.indexOf('pomodo-it-cache-v9') === -1, 'cache version must be bumped past v9');
      assert(sw.indexOf('pomodo-it-cache-v10') === -1, 'cache version must be bumped past v10');
      EXPECTED_IDS.forEach(function (id) {
        var rel = './icons/exercises/' + id + '.jpg';
        var full = path.join(__dirname, '..', 'icons', 'exercises', id + '.jpg');
        assert(fs.existsSync(full), 'sprite asset exists: ' + rel);
        assert(fs.statSync(full).size > 500, 'sprite asset is non-empty: ' + rel);
        assert(sw.indexOf(rel) !== -1, 'sw.js APP_SHELL caches ' + rel);
      });
    });

    test('styles.css provides themeable monotone sprite tokens, 2x2 steps animation, and reduced-motion pause', function () {
      var fs = require('fs');
      var path = require('path');
      var css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

      assert(css.indexOf('--sprite-blend:') !== -1, 'defines --sprite-blend token');
      assert(css.indexOf('--sprite-img-filter:') !== -1, 'defines --sprite-img-filter token');
      assert(css.indexOf('--sprite-tint-blend:') !== -1, 'defines --sprite-tint-blend token');
      assert(css.indexOf('@keyframes exercise-sprite-play') !== -1, 'defines 4-frame sprite keyframes');
      assert(css.indexOf('steps(1, end)') !== -1, 'uses crisp stepped sprite animation');
      assert(css.indexOf('translate3d(-50%, -50%, 0)') !== -1, 'crops bottom-right quadrant via GPU translate3d');
      assert(css.indexOf('var(--accent-short)') !== -1, 'tints sprite with theme accent variable');

      // Check light palettes override blend/filter for crisp monotone ink on light surfaces
      ['android-light', 'apple-light', 'paper-light'].forEach(function (pal) {
        var re = new RegExp('\\[data-palette="' + pal + '"\\]\\s*\\{([^}]+)\\}');
        var m = re.exec(css);
        assert(m && m[1].indexOf('--sprite-blend: multiply;') !== -1, pal + ' overrides --sprite-blend to multiply');
        assert(m && m[1].indexOf('--sprite-tint-blend: lighten;') !== -1, pal + ' overrides --sprite-tint-blend to lighten');
      });

      // Reduced motion pauses the sprite loop on Frame 0
      var rmIdx = css.indexOf('prefers-reduced-motion: reduce');
      assert(rmIdx !== -1, 'reduced motion block exists');
      var rmBlock = css.slice(rmIdx);
      assert(rmBlock.indexOf('.exercise-sprite-img') !== -1, 'reduced motion handles .exercise-sprite-img');
      assert(rmBlock.indexOf('animation: none') !== -1, 'reduced motion pauses sprite animation');

      // Zero hardcoded colors outside palette blocks
      var stripped = css.replace(/(?::root,\s*)?\[data-palette="[^"]+"\]\s*\{[^}]+\}/g, '');
      var hc = stripped.match(/(#[0-9a-f]{3,8}|rgba?\([^)]+\))/gi) || [];
      assertEq(hc.length, 0, 'hardcoded colors outside palettes: ' + hc.join(', '));

      // Expanded break notification utilizes full prompt space cleanly
      assert(css.indexOf('.prompt-toast[data-demo-open="true"]') !== -1, 'defines expanded break notification styles');
      assert(css.indexOf('@keyframes prompt-demo-enter') !== -1, 'defines smooth GPU reveal animation for guide');
    });
  }

  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    test('GuidedBreak hides exercise sprite guide by default and toggles on user request', function () {
      var Guided = isNode ? require('../js/guided-break.js') : root.PomodoIt.GuidedBreak;
      var el = document.createElement('div');
      document.body.appendChild(el);
      var handle = null;
      try {
        handle = Guided.mount(el);
        var wrap = el.querySelector('[data-stretch-demo]');
        var toggle = el.querySelector('[data-stretch-demo-toggle]');
        var img = el.querySelector('[data-stretch-sprite]');

        assertEq(wrap.hidden, true, 'sprite guide hidden by default');
        assertEq(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded false by default');
        assertEq(img.getAttribute('src') || '', '', 'does not load sprite image until asked');

        // User requests guide
        toggle.click();
        assertEq(wrap.hidden, false, 'sprite guide shown when user asks');
        assertEq(toggle.getAttribute('aria-expanded'), 'true', 'aria-expanded true when open');
        assertEq(img.getAttribute('src'), Guided.STRETCH_PROMPTS[0].sprite, 'loads active exercise sprite');

        // Advance to next stretch while guide is open -> updates sprite
        el.querySelector('[data-stretch-next]').click();
        assertEq(img.getAttribute('src'), Guided.STRETCH_PROMPTS[1].sprite, 'updates sprite on Next');

        // Toggle off hides again
        toggle.click();
        assertEq(wrap.hidden, true, 'hides guide on second click');
        assertEq(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded resets false');

        // Ending a break collapses an open guide automatically
        handle.setBreakActive(true, 0);
        toggle.click();
        assertEq(wrap.hidden, false, 'guide open during break');
        handle.setBreakActive(false);
        assertEq(wrap.hidden, true, 'collapses guide when break ends');
      } finally {
        if (handle) handle.destroy();
        if (el.parentNode) el.parentNode.removeChild(el);
      }
    });

    test('UIController breakExercise popup hides exercise sprite until user taps Show guide', function () {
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
      var data = Store.createDefaultData('2026-12-27');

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
        mountEl.querySelector('[data-preview-break]').click();

        var promptCard = mountEl.querySelector('[data-prompt-card]');
        var demoWrap = mountEl.querySelector('[data-prompt-demo]');
        var demoToggle = mountEl.querySelector('[data-prompt-demo-toggle]');
        var sprite = mountEl.querySelector('[data-prompt-sprite]');

        assertEq(demoToggle.hidden, false, 'Show guide button visible on breakExercise popup');
        assertEq(demoWrap.hidden, true, 'sprite animation hidden by default on popup');
        assertEq(promptCard.getAttribute('data-demo-open'), 'false', 'prompt card collapsed by default');
        assertEq(sprite.getAttribute('src') || '', '', 'sprite not loaded until requested');

        demoToggle.click();
        assertEq(demoWrap.hidden, false, 'sprite shown after tapping Show guide');
        assertEq(promptCard.getAttribute('data-demo-open'), 'true', 'prompt card expands when guide opens');
        assertEq(demoToggle.getAttribute('aria-expanded'), 'true', 'aria-expanded true');
        var firstSrc = sprite.getAttribute('src');
        assert(firstSrc && firstSrc.indexOf('./icons/exercises/') === 0, 'loads valid exercise sprite');

        mountEl.querySelector('[data-prompt-next]').click();
        assert(sprite.getAttribute('src') !== firstSrc, 'Next tip swaps to next exercise sprite');

        mountEl.querySelector('[data-prompt-skip]').click();
        assertEq(demoWrap.hidden, true, 'resets hidden after closing popup');
        assertEq(promptCard.getAttribute('data-demo-open'), 'false', 'prompt card collapses after closing popup');
      } finally {
        if (typeof unmount === 'function') unmount();
        if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl);
        Store.load = savedLoad;
        Store.save = savedSave;
        Audio.isFileProtocol = savedIsFile;
        Audio.unlock = savedUnlock;
        Audio.destroy = savedDestroy;
        Audio.setWakeLock = savedWake;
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
    suite: 'ExerciseGuides',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nExerciseGuides: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
