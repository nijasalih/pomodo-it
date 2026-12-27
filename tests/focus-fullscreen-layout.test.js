/* Zero-dependency TDD tests for full-screen borderless Focus page layout.
 * Verifies that the Focus tab uses the complete viewport real estate with no
 * outer component border/card box, scales the hero timer stage cleanly across
 * mobile and desktop viewports, preserves the minimized capsule mode, and keeps
 * Tasks / Stats / Settings compact and untouched.
 * Runs in Node.js (`node tests/focus-fullscreen-layout.test.js`) and via `test-runner.html`.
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

  function loadStyles() {
    var fs = require('fs');
    var path = require('path');
    return fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  }

  function stripComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
  }

  // Minimal brace-depth parser returning [{ selector, body, media }] for all style rules.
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

  function hasSelector(rules, targetSelector, targetMedia) {
    var wantMedia = targetMedia || '';
    return rules.some(function (r) {
      if (r.media !== wantMedia) return false;
      return r.selector.split(',').map(function (s) { return s.trim(); }).indexOf(targetSelector) !== -1;
    });
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  if (isNode) {
    test('focus page expands shell to full viewport real estate instead of narrow column', function () {
      var rules = parseRules(loadStyles());
      var focusShell = getDecls(rules, '.shell[data-page="focus"]', '');
      assertEq(focusShell['max-width'], 'none', 'focus shell must remove max-width constraint');
      assertEq(focusShell['width'], '100%', 'focus shell must span full width');

      var desktopRules = rules.filter(function (r) { return r.media === '@media (min-width: 900px)'; });
      var desktopFocusShell = getDecls(desktopRules, '.shell[data-page="focus"]', '@media (min-width: 900px)');
      assertEq(desktopFocusShell['max-width'], 'none', 'desktop focus shell must stay full-width');
    });

    test('focus page removes outer top-panel border, card radius, box-shadow, and panel background', function () {
      var rules = parseRules(loadStyles());
      var baseSel = '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .top-panel';
      var stickySel = '.shell[data-page="focus"][data-focus-bar-mode="sticky"]:not([data-focus-bar="minimized"]) .top-panel';

      [baseSel, stickySel].forEach(function (sel) {
        assert(hasSelector(rules, sel, ''), 'selector must exist: ' + sel);
        var d = getDecls(rules, sel, '');
        assertEq(d['border'], '0', sel + ' must have border: 0');
        assertEq(d['border-radius'], '0', sel + ' must have border-radius: 0');
        assertEq(d['background'], 'transparent', sel + ' must use transparent background');
        assertEq(d['box-shadow'], 'none', sel + ' must have box-shadow: none');
        assertEq(d['flex'], '1 1 auto', sel + ' must flex to fill full viewport height');
      });
    });

    test('focus page slot fills full height and ring stage expands across open space', function () {
      var rules = parseRules(loadStyles());
      var slotDecls = getDecls(rules, '.shell[data-page="focus"] .focus-bar-slot', '');
      assertEq(slotDecls['flex'], '1 1 auto', 'focus slot must fill available vertical space');
      assertEq(slotDecls['display'], 'flex', 'focus slot must use flex layout');
      assertEq(slotDecls['flex-direction'], 'column', 'focus slot must stack vertically');
      assertEq(slotDecls['margin'], '0', 'focus slot must not rely on margin: auto centering box');

      var ringRowSel = '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .ring-row';
      var ringRow = getDecls(rules, ringRowSel, '');
      assertEq(ringRow['flex'], '1 1 auto', 'ring-row must expand to claim full middle space');
      assertEq(ringRow['flex-direction'], 'column', 'mobile focus ring-row stacks cleanly');
      assertEq(ringRow['justify-content'], 'center', 'ring-row centers hero dial in open canvas');

      var ringStageSel = '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .ring-stage';
      var ringStage = getDecls(rules, ringStageSel, '');
      assert(ringStage['width'] && ringStage['width'].indexOf('196px') === -1, 'focus ring-stage must scale past compact 196px cap');
      assert(ringStage['width'] && ringStage['width'].indexOf('300px') !== -1, 'focus ring-stage should scale up to 300px on mobile');

      var panelDecls = getDecls(rules, '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .top-panel', '');
      assert(Boolean(panelDecls['--text-hero']), 'focus page overrides --text-hero token for larger timer clock');
    });

    test('focus page uses spacious desktop two-column hero stage while keeping controls ergonomic', function () {
      var rules = parseRules(loadStyles());
      var media = '@media (min-width: 900px)';

      var ringRow = getDecls(rules, '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .ring-row', media);
      assertEq(ringRow['flex-direction'], 'row', 'desktop focus ring-row lays out dial and active task side by side');

      var ringStage = getDecls(rules, '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .ring-stage', media);
      assert(ringStage['width'] && ringStage['width'].indexOf('380px') !== -1, 'desktop focus ring-stage scales up to 380px');

      var controls = getDecls(rules, '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .controls', media);
      assert(Boolean(controls['max-width']), 'desktop controls keep ergonomic max-width');

      var presetRow = getDecls(rules, '.shell[data-page="focus"]:not([data-focus-bar="minimized"]) .preset-row', media);
      assert(Boolean(presetRow['max-width']), 'desktop preset rail stays balanced');
    });

    test('non-focus pages and minimized floating capsule keep existing framed styles', function () {
      var rules = parseRules(loadStyles());
      var tasksPanel = getDecls(rules, '.shell[data-page="tasks"]:not([data-focus-bar="minimized"]) .top-panel', '');
      assertEq(tasksPanel['border'], '1px solid var(--panel-border-stuck)', 'tasks compact bar keeps border');
      assertEq(tasksPanel['border-radius'], 'var(--radius-tile)', 'tasks compact bar keeps rounded tile');

      var minPanel = getDecls(rules, '.shell[data-focus-bar="minimized"] .top-panel', '');
      assertEq(minPanel['position'], 'fixed', 'minimized capsule stays fixed');
      assertEq(minPanel['border'], '1px solid var(--panel-border)', 'minimized capsule keeps border');
      assertEq(minPanel['border-radius'], 'var(--side-dock-radius)', 'minimized capsule keeps pill radius');
    });

    test('focus page additions keep zero hardcoded colors and semantic font-size tokens', function () {
      var raw = loadStyles();
      var stripped = raw.replace(/(?::root,\s*)?\[data-palette="[^"]+"\]\s*\{[^}]+\}/g, '');
      var hc = stripped.match(/(#[0-9a-f]{3,8}|rgba?\([^)]+\))/gi) || [];
      assertEq(hc.length, 0, 'hardcoded colors outside palettes: ' + hc.join(', '));

      var allowed = {
        'var(--text-caption)': true,
        'var(--text-body)': true,
        'var(--text-heading)': true,
        'var(--text-hero)': true,
        '28px': true,
        '16px': true
      };
      var badSizes = [];
      var re = /font-size:\s*([^;]+);/g;
      var m;
      while ((m = re.exec(raw)) !== null) {
        var val = m[1].trim();
        if (!allowed[val]) badSizes.push(val);
      }
      assertEq(badSizes.length, 0, 'disallowed font-size literals: ' + badSizes.join(', '));
    });
  }

  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    test('DOM smoke: focus page renders single borderless top-panel inside focus-bar-slot', function () {
      var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
      var Audio = isNode ? require('../js/alert-audio-service.js') : root.PomodoIt.AlertAudioService;
      var UI = isNode ? require('../js/ui-controller.js') : root.PomodoIt.UIController;

      var savedLoad = Store.load;
      var savedSave = Store.save;
      var savedIsFile = Audio.isFileProtocol;
      var savedUnlock = Audio.unlock;
      var savedDestroy = Audio.destroy;
      var savedWake = Audio.setWakeLock;
      var storeData = Store.createDefaultData('2026-12-27');

      Store.load = function () { return JSON.parse(JSON.stringify(storeData)); };
      Store.save = function (d) { storeData = JSON.parse(JSON.stringify(d)); return true; };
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
        assertEq(shell.getAttribute('data-page'), 'focus', 'mounts on focus page');
        var slots = mountEl.querySelectorAll('[data-focus-bar-slot]');
        var panels = mountEl.querySelectorAll('.top-panel');
        assertEq(slots.length, 1, 'single focus-bar-slot');
        assertEq(panels.length, 1, 'single top-panel');
        assert(slots[0].contains(panels[0]), 'top-panel lives inside focus-bar-slot');
        assert(Boolean(mountEl.querySelector('.ring-row')), 'ring-row present');
        assert(Boolean(mountEl.querySelector('.ring-stage')), 'ring-stage present');
        assert(Boolean(mountEl.querySelector('.controls')), 'controls present');
        assert(Boolean(mountEl.querySelector('.focus-launchers')), 'focus-launchers present');
      } finally {
        if (typeof unmount === 'function') unmount();
        if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl);
        Store.load = savedLoad;
        Store.save = savedSave;
        Audio.isFileProtocol = savedIsFile;
        Audio.unlock = savedUnlock;
        Audio.destroy = savedDestroy;
        Audio.setWakeLock = savedWake;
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
    suite: 'FocusFullscreenLayout',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nFocusFullscreenLayout: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
