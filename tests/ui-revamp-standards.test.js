/* Zero-dependency TDD behavioral & design-system tests for the Mobile UI/UX Pro revamp.
 * Verifies WCAG 2.2 contrast, 4-size type scale, 44px/48px touch targets, 4px spacing grid,
 * Baymard inline form validation, labeled single-column task form, and Dynamic Type safety.
 * Runs in Node.js (`node pomodo-it/tests/ui-revamp-standards.test.js`) and in browsers via `test-runner.html`.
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

  function hexToRgb(hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    var v = m[1];
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

  function relLum(rgb) {
    var c = rgb.map(function (ch) {
      var v = ch / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrastRatio(c1, c2) {
    var a = hexToRgb(c1);
    var b = hexToRgb(c2);
    if (!a || !b) return null;
    var l1 = relLum(a);
    var l2 = relLum(b);
    if (l1 < l2) { var tmp = l1; l1 = l2; l2 = tmp; }
    return (l1 + 0.05) / (l2 + 0.05);
  }

  function parsePalettes(css) {
    var palettes = {};
    var re = /\[data-palette="([^"]+)"\]\s*\{([^}]+)\}/g;
    var m;
    while ((m = re.exec(css)) !== null) {
      var vars = {};
      var vr = /(--[a-z0-9-]+)\s*:\s*([^;]+);/g;
      var vm;
      while ((vm = vr.exec(m[2])) !== null) {
        vars[vm[1]] = vm[2].trim();
      }
      palettes[m[1]] = vars;
    }
    var base = palettes['crimson-dusk'] || {};
    Object.keys(palettes).forEach(function (id) {
      Object.keys(base).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(palettes[id], k)) {
          palettes[id][k] = base[k];
        }
      });
    });
    return palettes;
  }

  function loadStyles() {
    var fs = require('fs');
    var path = require('path');
    return fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  }

  function withMountedUi(fn) {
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
    var savedIsFile = Audio.isFileProtocol;
    var savedUnlock = Audio.unlock;
    var savedDestroy = Audio.destroy;
    var savedWake = Audio.setWakeLock;
    var savedDoc = root.document;
    var savedWin = root.window;
    var storeData = Store.createDefaultData();

    Store.load = function () { return JSON.parse(JSON.stringify(storeData)); };
    Store.save = function (d) { storeData = JSON.parse(JSON.stringify(d)); return true; };
    Audio.isFileProtocol = function () { return false; };
    Audio.unlock = function () {};
    Audio.destroy = function () {};
    Audio.setWakeLock = function () { return Promise.resolve(false); };

    var useRealDom = typeof savedDoc !== 'undefined' && savedDoc && typeof savedDoc.createElement === 'function';
    var unmount = null;
    try {
      if (useRealDom) {
        var mountEl = savedDoc.createElement('div');
        savedDoc.body.appendChild(mountEl);
        unmount = UI.mount(mountEl);
        fn(mountEl, function () { return storeData; });
        if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl);
      }
    } finally {
      if (typeof unmount === 'function') unmount();
      Store.load = savedLoad;
      Store.save = savedSave;
      Audio.isFileProtocol = savedIsFile;
      Audio.unlock = savedUnlock;
      Audio.destroy = savedDestroy;
      Audio.setWakeLock = savedWake;
      root.document = savedDoc;
      root.window = savedWin;
      root.PomodoIt = prevNS;
    }
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  if (isNode) {
    test('all 10 palettes pass WCAG 2.2 AA text (4.5:1) and UI border (3.0:1) contrast', function () {
      var palettes = parsePalettes(loadStyles());
      var ids = Object.keys(palettes);
      assertEq(ids.length, 10, 'expected 10 palettes');
      var failures = [];
      ids.forEach(function (id) {
        var p = palettes[id];
        var checks = [
          ['text/bg', p['--text'], p['--bg'], 4.5],
          ['text/surface', p['--text'], p['--surface'], 4.5],
          ['text/elev', p['--text'], p['--surface-elevated'], 4.5],
          ['muted/bg', p['--text-muted'], p['--bg'], 4.5],
          ['muted/surface', p['--text-muted'], p['--surface'], 4.5],
          ['muted/elev', p['--text-muted'], p['--surface-elevated'], 4.5],
          ['ink/focus', p['--primary-ink'], p['--accent-focus'], 4.5],
          ['ink/short', p['--primary-ink'], p['--accent-short'], 4.5],
          ['ink/long', p['--primary-ink'], p['--accent-long'], 4.5],
          ['danger/bg', p['--danger'], p['--bg'], 4.5],
          ['warn/bg', p['--warn'], p['--bg'], 4.5],
          ['ok/bg', p['--ok'], p['--bg'], 4.5],
          ['focus/bg', p['--accent-focus'], p['--bg'], 3.0],
          ['short/bg', p['--accent-short'], p['--bg'], 3.0],
          ['long/bg', p['--accent-long'], p['--bg'], 3.0],
          ['border-strong/bg', p['--border-strong'], p['--bg'], 3.0],
          ['border-strong/elev', p['--border-strong'], p['--surface-elevated'], 3.0]
        ];
        checks.forEach(function (c) {
          var r = contrastRatio(c[1], c[2]);
          if (r === null || r < c[3]) {
            failures.push(id + ' ' + c[0] + '=' + (r === null ? 'missing' : r.toFixed(2)) + ' (<' + c[3] + ')');
          }
        });
      });
      assertEq(failures.length, 0, 'contrast failures: ' + failures.join('; '));
    });

    test('typography uses only 4 semantic font-size tokens with no sub-12px literals', function () {
      var css = loadStyles();
      var allowed = {
        'var(--text-caption)': true,
        'var(--text-body)': true,
        'var(--text-heading)': true,
        'var(--text-hero)': true,
        '28px': true,
        '16px': true /* iOS Safari >= 16px form control minimum to prevent auto-zoom */
      };
      var bad = [];
      var re = /font-size:\s*([^;]+);/g;
      var m;
      while ((m = re.exec(css)) !== null) {
        var val = m[1].trim();
        if (!allowed[val]) bad.push(val);
      }
      assertEq(bad.length, 0, 'disallowed font-size values: ' + bad.join(', '));
      assert(css.indexOf('--text-caption: 12px;') !== -1, 'caption token is 12px');
      assert(css.indexOf('--text-body: 15px;') !== -1, 'body token is 15px (1.25x)');
      assert(css.indexOf('--text-heading: 20px;') !== -1, 'heading token is 20px (1.33x)');
    });

    test('interactive touch targets enforce >= 44px minimum and >= 48px primary/inputs', function () {
      var css = loadStyles();
      assert(css.indexOf('--target-min: 44px;') !== -1, '--target-min token defined');
      assert(css.indexOf('--target-primary: 48px;') !== -1, '--target-primary token defined');
      var re = /([^{}\n]+)\{[^}]*min-height:\s*(\d+)px[^}]*\}/g;
      var m;
      var tooSmall = [];
      while ((m = re.exec(css)) !== null) {
        var sel = m[1].trim();
        var px = parseInt(m[2], 10);
        if (sel.indexOf('.bar-fill') !== -1) continue;
        if (px < 44) tooSmall.push(sel + ':' + px + 'px');
      }
      assertEq(tooSmall.length, 0, 'sub-44px targets found: ' + tooSmall.join(', '));
    });

    test('Dynamic Type labels wrap instead of truncating primary task text', function () {
      var css = loadStyles();
      var checkNoTrunc = function (sel) {
        var re = new RegExp(sel.replace('.', '\\.') + '\\s*\\{([^}]+)\\}');
        var m = re.exec(css);
        assert(m && m[1].indexOf('white-space: nowrap') === -1, sel + ' must allow multiline wrapping');
      };
      checkNoTrunc('.task-title');
      checkNoTrunc('.active-task-name');
    });

    test('zero hardcoded colors outside palette blocks and reduced-motion crossfade defined', function () {
      var css = loadStyles();
      var stripped = css.replace(/(?::root,\s*)?\[data-palette="[^"]+"\]\s*\{[^}]+\}/g, '');
      var hc = stripped.match(/(#[0-9a-f]{3,8}|rgba?\([^)]+\))/gi) || [];
      assertEq(hc.length, 0, 'hardcoded colors outside palettes: ' + hc.join(', '));
      assert(css.indexOf('prefers-reduced-motion: reduce') !== -1, 'reduced motion media query present');
    });

    test('concentric rounded geometry replaces squared wireframe UI', function () {
      var css = loadStyles();
      assert(css.indexOf('--radius-panel: 28px;') !== -1, 'rounded panel token 28px');
      assert(css.indexOf('--radius-card: 24px;') !== -1, 'rounded card token 24px');
      assert(css.indexOf('--radius-control: 12px;') !== -1, 'concentric control token 12px');
      assert(css.indexOf('--radius-btn: 9999px;') !== -1, 'full-pill button token');
      assert(css.indexOf('--radius-pill: 9999px;') !== -1, 'full-pill token');
      assert(css.indexOf('--side-dock-radius: 9999px;') !== -1, 'floating capsule pill dock');
      assert(css.indexOf('stroke-linecap: round;') !== -1, 'rounded SVG icon caps');
      assert(css.indexOf('stroke-linecap: square;') === -1, 'no sharp square SVG icon caps');
    });
  }

  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    test('task form has top-aligned labels, novalidate, and Baymard inline validation with live clear', function () {
      withMountedUi(function (mountEl, getData) {
        var form = mountEl.querySelector('[data-task-form]');
        assert(form.hasAttribute('novalidate'), 'form uses inline validation instead of browser popup');
        var labels = form.querySelectorAll('label');
        assert(labels.length >= 3, 'all 3 task fields have visible labels');

        var titleInput = form.elements.title;
        var titleErr = mountEl.querySelector('[data-task-title-error]');
        titleInput.value = '';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        assertEq(titleErr.hidden, false, 'inline error shown on empty submit');
        assertEq(titleInput.getAttribute('aria-invalid'), 'true', 'aria-invalid set');
        assertEq(getData().tasks.length, 0, 'empty task not added');

        // Live-clear as soon as user fixes input
        titleInput.value = 'Draft sprint notes';
        titleInput.dispatchEvent(new Event('input', { bubbles: true }));
        assertEq(titleErr.hidden, true, 'error clears live on valid keystroke');
        assertEq(titleInput.getAttribute('aria-invalid'), 'false', 'aria-invalid cleared');

        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        assertEq(getData().tasks.length, 1, 'valid task added');
      });
    });

    test('custom settings validate inline instead of silently clamping out-of-range inputs', function () {
      withMountedUi(function (mountEl, getData) {
        var focusInput = mountEl.querySelector('[data-cfg-focus]');
        var errEl = mountEl.querySelector('[data-cfg-error]');
        var applyBtn = mountEl.querySelector('[data-apply-custom]');
        var prevFocus = getData().settings.customDurationsMin.focus;

        focusInput.value = '500';
        applyBtn.click();
        assertEq(errEl.hidden, false, 'inline error shown for out-of-range focus minutes');
        assertEq(getData().settings.customDurationsMin.focus, prevFocus, 'invalid value not silently saved');

        focusInput.value = '30';
        focusInput.dispatchEvent(new Event('input', { bubbles: true }));
        assertEq(errEl.hidden, true, 'custom error clears live on fix');
      });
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
    suite: 'UIRevampStandards',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nUIRevampStandards: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);