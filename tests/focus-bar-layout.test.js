/* Zero-dependency behavioral tests for single-component compositor-only Focus Bar:
 * ONE `.top-panel` inside `.focus-bar-slot` transitions smoothly into the floating capsule
 * on scroll using uniform GPU transform + opacity (zero vertical stretching, zero layout thrash,
 * zero scroll-jitter loops, zero duplicate mini-timer DOM).
 * Runs in Node.js (`node pomodo-it/tests/focus-bar-layout.test.js`) and in browsers via `test-runner.html`.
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

  function assertUniformScale(transformStr, msg) {
    if (!transformStr) return;
    var re = /scale\(\s*([^,)]+)(?:\s*,\s*([^)]+))?\s*\)/g;
    var m;
    while ((m = re.exec(transformStr)) !== null) {
      var sx = parseFloat(m[1]);
      var sy = m[2] !== undefined ? parseFloat(m[2]) : sx;
      assert(Math.abs(sx - sy) < 0.0001, (msg || 'scale must be uniform') + ' — got scale(' + sx + ', ' + sy + ')');
      assert(sx >= 0.85 && sx <= 1.05, (msg || 'scale must stay subtle') + ' — got scale(' + sx + ')');
    }
  }

  function createStubEl(tag) {
    var listeners = {};
    var attrs = {};
    var styles = {};
    var rectFn = function () { return { height: 220, width: 360, top: 0, left: 0 }; };
    var animations = [];
    var el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      tabIndex: -1,
      textContent: '',
      className: '',
      innerHTML: '',
      offsetHeight: 220,
      offsetWidth: 360,
      options: [],
      style: {
        minHeight: '',
        transform: '',
        transformOrigin: '',
        transition: '',
        opacity: '',
        willChange: '',
        borderRadius: '',
        setProperty: function (k, v) { styles[k] = String(v); },
        getPropertyValue: function (k) { return styles[k] || ''; }
      },
      classList: {
        _set: {},
        add: function (c) { this._set[c] = true; },
        remove: function (c) { delete this._set[c]; },
        toggle: function (c, force) {
          if (force === undefined ? !this._set[c] : force) this._set[c] = true;
          else delete this._set[c];
        },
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
      appendChild: function (child) { return child; },
      contains: function () { return false; },
      focus: function () {},
      blur: function () {},
      _setRectFn: function (fn) { rectFn = fn; },
      _getAnimations: function () { return animations; },
      _enableWaapi: function () {
        el.animate = function (keyframes, options) {
          var anim = {
            keyframes: keyframes,
            options: options || {},
            cancelled: false,
            finished: false,
            onfinish: null,
            oncancel: null,
            cancel: function () {
              if (this.cancelled || this.finished) return;
              this.cancelled = true;
              if (typeof this.oncancel === 'function') this.oncancel();
            },
            finish: function () {
              if (this.cancelled || this.finished) return;
              this.finished = true;
              if (typeof this.onfinish === 'function') this.onfinish();
            }
          };
          animations.push(anim);
          return anim;
        };
      },
      getBoundingClientRect: function () { return rectFn(); },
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
    var savedStopAlarm = Audio.stopAlarm;
    var savedStartAlarm = Audio.startAlarm;
    var savedNotify = Audio.notifyPhaseEnd;
    var savedSetWakeLock = Audio.setWakeLock;
    var savedIsFile = Audio.isFileProtocol;
    var savedUnlock = Audio.unlock;
    var savedDestroy = Audio.destroy;
    var savedSetInterval = root.setInterval;
    var savedClearInterval = root.clearInterval;
    var savedSetTimeout = root.setTimeout;
    var savedClearTimeout = root.clearTimeout;
    var savedDateNow = Date.now;
    var savedGuidedMount = Guided.mount;
    var savedDocument = root.document;
    var savedWindow = root.window;

    var currentNow = opts.nowMs || Date.UTC(2026, 11, 26, 10, 0, 0);
    Date.now = function () { return currentNow; };

    var storeData = opts.data || Store.createDefaultData();
    var calls = { scrollTo: [] };
    var nextTimerId = 1;
    var pendingTimers = {};
    var reducedMotion = Boolean(opts.reducedMotion);
    var desktopDock = Boolean(opts.desktopDock);
    var scrollY = typeof opts.scrollY === 'number' ? opts.scrollY : 0;
    var winListeners = {};
    var rafQueue = {};
    var nextRafId = 1;
    var rafNow = 0;

    var fakeRaf = function (cb) {
      var id = nextRafId++;
      rafQueue[id] = cb;
      return id;
    };
    var fakeCancelRaf = function (id) { delete rafQueue[id]; };
    var stepRafFrames = function (count) {
      for (var n = 0; n < count; n++) {
        rafNow += 16;
        var ids = Object.keys(rafQueue);
        if (!ids.length) break;
        for (var i = 0; i < ids.length; i++) {
          var id = ids[i];
          var cb = rafQueue[id];
          if (cb) {
            delete rafQueue[id];
            cb(rafNow);
          }
        }
      }
    };

    var fakeSetTimeout = function (cb) {
      var id = nextTimerId++;
      pendingTimers[id] = cb;
      return id;
    };
    var fakeClearTimeout = function (id) { delete pendingTimers[id]; };
    var flushTimeouts = function () {
      var ids = Object.keys(pendingTimers);
      for (var i = 0; i < ids.length; i++) {
        var id = ids[i];
        var cb = pendingTimers[id];
        if (cb) {
          delete pendingTimers[id];
          cb();
        }
      }
    };
    var fakeMatchMedia = function (q) {
      return {
        matches: Boolean(
          (reducedMotion && q === '(prefers-reduced-motion: reduce)') ||
          (desktopDock && q === '(min-width: 900px)')
        )
      };
    };
    var fakeScrollTo = function (arg, y) {
      calls.scrollTo.push(typeof arg === 'object' ? arg : { top: y });
    };

    Store.load = function () { return JSON.parse(JSON.stringify(storeData)); };
    Store.save = function (d) {
      storeData = JSON.parse(JSON.stringify(d));
      return true;
    };

    Audio.startAlarm = function () {};
    Audio.stopAlarm = function () {};
    Audio.notifyPhaseEnd = function () {};
    Audio.setWakeLock = function () { return Promise.resolve(false); };
    Audio.isFileProtocol = function () { return false; };
    Audio.unlock = function () {};
    Audio.destroy = function () {};

    Guided.mount = function () {
      return {
        setBreakActive: function () {},
        syncHydration: function () {},
        destroy: function () {}
      };
    };

    root.setInterval = function () { return 42; };
    root.clearInterval = function () {};
    root.setTimeout = fakeSetTimeout;
    root.clearTimeout = fakeClearTimeout;

    var savedWinProps = {};
    var winObj;
    if (typeof savedWindow === 'undefined') {
      winObj = {
        scrollY: scrollY,
        addEventListener: function (type, handler) {
          winListeners[type] = winListeners[type] || [];
          winListeners[type].push(handler);
        },
        removeEventListener: function (type, handler) {
          if (!winListeners[type]) return;
          winListeners[type] = winListeners[type].filter(function (f) { return f !== handler; });
        },
        setInterval: root.setInterval,
        clearInterval: root.clearInterval,
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        matchMedia: fakeMatchMedia,
        scrollTo: fakeScrollTo,
        requestAnimationFrame: opts.useRaf ? fakeRaf : undefined,
        cancelAnimationFrame: opts.useRaf ? fakeCancelRaf : undefined,
        location: { search: '', pathname: '/', hash: '', protocol: 'https:' },
        history: { replaceState: function () {} }
      };
      root.window = winObj;
    } else {
      winObj = savedWindow;
      savedWinProps = {
        setTimeout: savedWindow.setTimeout,
        clearTimeout: savedWindow.clearTimeout,
        matchMedia: savedWindow.matchMedia,
        scrollTo: savedWindow.scrollTo,
        requestAnimationFrame: savedWindow.requestAnimationFrame,
        cancelAnimationFrame: savedWindow.cancelAnimationFrame
      };
      savedWindow.setTimeout = fakeSetTimeout;
      savedWindow.clearTimeout = fakeClearTimeout;
      savedWindow.matchMedia = fakeMatchMedia;
      savedWindow.scrollTo = fakeScrollTo;
      savedWindow.requestAnimationFrame = opts.useRaf ? fakeRaf : undefined;
      savedWindow.cancelAnimationFrame = opts.useRaf ? fakeCancelRaf : undefined;
    }

    var useRealDom = typeof savedDocument !== 'undefined' && savedDocument && typeof savedDocument.createElement === 'function';
    var fire = function (target, type, extra) {
      if (!target) return;
      if (useRealDom && typeof Event === 'function') {
        target.dispatchEvent(new Event(type, { bubbles: true }));
      } else {
        target.dispatchEvent(Object.assign({ type: type, target: target, preventDefault: function () {} }, extra || {}));
      }
    };
    var setScrollY = function (y) {
      scrollY = y;
      winObj.scrollY = y;
      if (useRealDom) {
        try { Object.defineProperty(winObj, 'pageYOffset', { configurable: true, get: function () { return y; } }); } catch (_e) {}
        winObj.dispatchEvent(new Event('scroll'));
      } else {
        var list = (winListeners.scroll || []).slice();
        for (var i = 0; i < list.length; i++) list[i]();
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
          if (sel === '.top-panel' && opts.useWaapi) {
            queryCache[sel]._enableWaapi();
          }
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
        getMarkup: function () { return mountEl.innerHTML; },
        q: q,
        click: function (sel) { fire(q(sel), 'click'); },
        scrollToY: setScrollY,
        flushTimeouts: flushTimeouts,
        stepRafFrames: stepRafFrames,
        pendingRafCount: function () { return Object.keys(rafQueue).length; },
        pendingTimeoutCount: function () { return Object.keys(pendingTimers).length; },
        pointerDown: function (sel) { fire(q(sel), 'pointerdown'); }
      });
    } finally {
      if (typeof unmount === 'function') unmount();
      Store.load = savedLoad;
      Store.save = savedSave;
      Audio.stopAlarm = savedStopAlarm;
      Audio.startAlarm = savedStartAlarm;
      Audio.notifyPhaseEnd = savedNotify;
      Audio.setWakeLock = savedSetWakeLock;
      Audio.isFileProtocol = savedIsFile;
      Audio.unlock = savedUnlock;
      Audio.destroy = savedDestroy;
      Guided.mount = savedGuidedMount;
      root.setInterval = savedSetInterval;
      root.clearInterval = savedClearInterval;
      root.setTimeout = savedSetTimeout;
      root.clearTimeout = savedClearTimeout;
      Date.now = savedDateNow;
      root.document = savedDocument;
      if (typeof savedWindow === 'undefined') {
        delete root.window;
      } else {
        savedWindow.setTimeout = savedWinProps.setTimeout;
        savedWindow.clearTimeout = savedWinProps.clearTimeout;
        savedWindow.matchMedia = savedWinProps.matchMedia;
        savedWindow.scrollTo = savedWinProps.scrollTo;
        savedWindow.requestAnimationFrame = savedWinProps.requestAnimationFrame;
        savedWindow.cancelAnimationFrame = savedWinProps.cancelAnimationFrame;
        root.window = savedWindow;
      }
      root.PomodoIt = prevNS;
    }
  }

  var tests = [];
  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  test('renders a single morphing focus bar with header & settings minimize toggles and no duplicate side-dock', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    withUiHarness({ data: Store.createDefaultData() }, function (h) {
      var html = h.getMarkup();
      assert(html.indexOf('data-focus-bar-slot') !== -1, 'layout spacer slot present');
      assert(html.indexOf('data-side-dock') === -1, 'no separate side-dock element');
      assert(html.indexOf('data-side-clock') === -1, 'no duplicate side clock');
      assert(html.indexOf('data-side-progress') === -1, 'no duplicate side SVG ring');
      assert(html.indexOf('data-side-action') === -1, 'no duplicate side action button');
      assert(html.indexOf('data-side-mute') === -1, 'no duplicate side mute button');
      assert(html.indexOf('data-toggle-minimize') !== -1, 'header minimize mode toggle present');
      assert(html.indexOf('data-cfg-minimize') !== -1, 'settings minimize mode switch present');
      assertEq(h.q('.shell').getAttribute('data-focus-bar-mode'), 'auto', 'defaults to auto minimize mode');
    });
  });

  test('focusBarMode toggle switches between flush sticky top bar and auto-minimize side capsule', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    var defaults = Store.createDefaultSettings();
    assertEq(defaults.focusBarMode, 'auto', 'default setting is auto');

    withUiHarness({ data: Store.createDefaultData(), scrollY: 0 }, function (h) {
      var shell = h.q('.shell');
      var headerBtn = h.q('[data-toggle-minimize]');
      var cfgSwitch = h.q('[data-cfg-minimize]');

      // Toggle via header button -> flush sticky mode
      h.click('[data-toggle-minimize]');
      assertEq(shell.getAttribute('data-focus-bar-mode'), 'sticky', 'header toggle enters sticky flush mode');
      assertEq(headerBtn.getAttribute('aria-pressed'), 'false', 'aria-pressed false when minimize disabled');
      assertEq(cfgSwitch.checked, false, 'settings switch synced off');

      // Scrolling down in sticky mode must NOT minimize to side
      h.scrollToY(240);
      assertEq(shell.getAttribute('data-focus-bar'), 'top', 'sticky mode stays flush at top on scroll');

      // Switch back to auto-minimize via Settings while scrolled -> minimizes immediately
      cfgSwitch.checked = true;
      var changeEv = typeof Event === 'function'
        ? new Event('change', { bubbles: true })
        : { type: 'change', target: cfgSwitch, preventDefault: function () {} };
      cfgSwitch.dispatchEvent(changeEv);
      assertEq(shell.getAttribute('data-focus-bar-mode'), 'auto', 'settings switch enables auto-minimize');
      assertEq(headerBtn.getAttribute('aria-pressed'), 'true', 'aria-pressed true when minimize enabled');
      assertEq(shell.getAttribute('data-focus-bar'), 'minimized', 'minimizes to side when already scrolled');

      // Switching back to sticky while minimized expands cleanly to flush top
      h.click('[data-toggle-minimize]');
      assertEq(shell.getAttribute('data-focus-bar-mode'), 'sticky', 're-enters sticky mode');
      assertEq(shell.getAttribute('data-focus-bar'), 'top', 'expands cleanly back to flush top');
    });
  });

  test('scroll transitions the same top-panel with uniform compositor transform + opacity (no border-radius thrash or stretching)', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    withUiHarness({ data: Store.createDefaultData(), scrollY: 0 }, function (h) {
      var shell = h.q('.shell');
      var slot = h.q('[data-focus-bar-slot]');
      var panel = h.q('.top-panel');
      var ring = h.q('.ring-stage');

      // Provide distinct rects for top vs capsule (when Node stub is used)
      if (typeof panel._setRectFn === 'function') {
        panel._setRectFn(function () {
          return shell.getAttribute('data-focus-bar') === 'minimized'
            ? { left: 140, top: 680, width: 220, height: 54 }
            : { left: 0, top: 0, width: 360, height: 220 };
        });
      }

      assertEq(shell.getAttribute('data-focus-bar'), 'top', 'starts full');
      assertEq(panel.getAttribute('aria-hidden'), null, 'panel never hidden from assistive tech');
      assertEq(ring.getAttribute('role'), null, 'ring is not a scroll button while full');

      // Dead-band before threshold
      h.scrollToY(90);
      assertEq(shell.getAttribute('data-focus-bar'), 'top', 'stays full before 120px');

      // Scroll past 120px -> smooth uniform entrance on same panel
      h.scrollToY(140);
      assertEq(shell.getAttribute('data-focus-bar'), 'minimized', 'switches same panel to minimized');
      assertEq(shell.getAttribute('data-bar-anim'), 'minimizing', 'marks active transition');
      assertEq(slot.style.minHeight, '220px', 'preserves layout slot height to prevent scroll jump');
      assert(panel.style.transition.indexOf('transform') !== -1, 'animates transform on same component');
      assert(panel.style.transition.indexOf('opacity') !== -1, 'animates opacity on same component');
      assertEq(panel.style.transition.indexOf('border-radius'), -1, 'never animates border-radius on main thread');
      assertEq(panel.style.borderRadius, '', 'never sets inline border-radius');
      assertUniformScale(panel.style.transform, 'minimize fallback scale must be uniform');
      assertEq(ring.getAttribute('role'), 'button', 'ring acts as scroll-to-top trigger while minimized');

      h.flushTimeouts();
      assertEq(shell.getAttribute('data-bar-anim'), null, 'clears animation state after completion');
      assertEq(panel.style.transition, '', 'clears inline transition after settle');
      assertEq(panel.style.transform, '', 'clears inline transform after settle');
      assertEq(panel.style.opacity, '', 'clears inline opacity after settle');

      // Hysteresis dead-band scrolling upward
      h.scrollToY(90);
      assertEq(shell.getAttribute('data-focus-bar'), 'minimized', 'stays minimized inside dead-band');

      // Back near top -> smooth uniform expand on same panel
      h.scrollToY(24);
      assertEq(shell.getAttribute('data-focus-bar'), 'top', 'switches same panel back to full');
      assertEq(shell.getAttribute('data-bar-anim'), 'expanding', 'marks active expand transition');
      assert(panel.style.transition.indexOf('transform') !== -1, 'animates expand transform');
      assertEq(panel.style.transition.indexOf('border-radius'), -1, 'expand never animates border-radius');
      assertUniformScale(panel.style.transform, 'expand fallback scale must be uniform');
      assertEq(ring.getAttribute('role'), null, 'ring no longer button when full');

      h.flushTimeouts();
      assertEq(shell.getAttribute('data-bar-anim'), null, 'clears expand animation state');
      assertEq(slot.style.minHeight, '', 'releases slot min-height once back at top');
    });
  });

  test('WAAPI compositor transition uses uniform scale + opacity only, adapts for desktop side-dock, and cancels cleanly on reversal', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    withUiHarness({ data: Store.createDefaultData(), scrollY: 0, useWaapi: true }, function (h) {
      var shell = h.q('.shell');
      var panel = h.q('.top-panel');
      if (typeof panel._getAnimations !== 'function') return;

      h.scrollToY(160);
      var anims = panel._getAnimations();
      assertEq(anims.length, 1, 'starts one WAAPI animation on minimize');
      var minAnim = anims[0];
      assertEq(shell.getAttribute('data-bar-anim'), 'minimizing', 'sets minimizing attr');
      assertEq(minAnim.keyframes.length, 2, 'two clean compositor keyframes');
      minAnim.keyframes.forEach(function (kf) {
        assert(!Object.prototype.hasOwnProperty.call(kf, 'borderRadius'), 'WAAPI never animates borderRadius');
        assert(!Object.prototype.hasOwnProperty.call(kf, 'width'), 'WAAPI never animates width');
        assert(!Object.prototype.hasOwnProperty.call(kf, 'height'), 'WAAPI never animates height');
        assertUniformScale(kf.transform, 'WAAPI minimize keyframe must not stretch');
      });
      assertEq(minAnim.options.easing, 'cubic-bezier(0.22, 1, 0.36, 1)', 'uses smooth deceleration curve');
      assertEq(h.pendingTimeoutCount(), 0, 'no fallback timeout needed when WAAPI is active');
      assertEq(panel.style.transformOrigin, 'right bottom', 'mobile capsule scales from bottom-right anchor');

      // Rapid scroll reversal cancels the in-flight animation before starting expand
      h.scrollToY(0);
      assertEq(minAnim.cancelled, true, 'cancels in-flight minimize animation');
      assertEq(anims.length, 2, 'launches expand WAAPI animation');
      var expAnim = anims[1];
      assertEq(shell.getAttribute('data-bar-anim'), 'expanding', 'sets expanding attr');
      assertEq(panel.style.transformOrigin, 'top center', 'expanded hero anchors at top center');
      expAnim.keyframes.forEach(function (kf) {
        assertUniformScale(kf.transform, 'WAAPI expand keyframe must not stretch');
      });

      expAnim.finish();
      assertEq(shell.getAttribute('data-bar-anim'), null, 'clears attr when WAAPI finishes');
      assertEq(panel.style.transformOrigin, '', 'clears transformOrigin when WAAPI finishes');
      assertEq(h.q('[data-focus-bar-slot]').style.minHeight, '', 'releases slot min-height when expand finishes');
    });

    // Desktop >= 900px side-dock slides in from the right edge
    withUiHarness({ data: Store.createDefaultData(), scrollY: 0, useWaapi: true, desktopDock: true }, function (h) {
      var panel = h.q('.top-panel');
      if (typeof panel._getAnimations !== 'function') return;
      h.scrollToY(160);
      var anims = panel._getAnimations();
      assertEq(anims.length, 1, 'starts desktop side-dock WAAPI animation');
      assertEq(panel.style.transformOrigin, 'right center', 'desktop dock anchors at right center');
      assert(anims[0].keyframes[0].transform.indexOf('translate3d(24px, 0, 0)') !== -1, 'desktop dock glides in from right');
      assertUniformScale(anims[0].keyframes[0].transform, 'desktop dock scale must be uniform');
    });
  });

  test('clicking ring-stage scrolls smoothly to top only while minimized and respects reduced motion', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    withUiHarness({ data: Store.createDefaultData(), scrollY: 0 }, function (h) {
      h.click('.ring-stage');
      assertEq(h.calls.scrollTo.length, 0, 'does not scroll when already full at top');

      h.scrollToY(180);
      h.click('.ring-stage');
      assertEq(h.calls.scrollTo.length, 1, 'scrolls to top when minimized');
      assertEq(h.calls.scrollTo[0].top, 0, 'target is top 0');
      assertEq(h.calls.scrollTo[0].behavior, 'smooth', 'smooth scroll by default');
    });

    withUiHarness({ data: Store.createDefaultData(), scrollY: 200, reducedMotion: true, useWaapi: true }, function (h) {
      assertEq(h.q('.shell').getAttribute('data-bar-anim'), null, 'no animation on boot under reduced motion');
      h.click('.ring-stage');
      assertEq(h.calls.scrollTo[0].behavior, 'auto', 'auto scroll under reduced motion');

      h.scrollToY(0);
      assertEq(h.q('.shell').getAttribute('data-bar-anim'), null, 'skips reverse transition under reduced motion');
      assertEq(h.pendingTimeoutCount(), 0, 'no timeout scheduled under reduced motion');
      if (typeof h.q('.top-panel')._getAnimations === 'function') {
        assertEq(h.q('.top-panel')._getAnimations().length, 0, 'no WAAPI animation under reduced motion');
      }
    });
  });

  test('rapid scroll reversal cancels prior fallback timer cleanly', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    withUiHarness({ data: Store.createDefaultData(), scrollY: 0 }, function (h) {
      h.scrollToY(180);
      assertEq(h.q('.shell').getAttribute('data-bar-anim'), 'minimizing', 'starts minimizing transition');
      h.scrollToY(0);
      assertEq(h.q('.shell').getAttribute('data-bar-anim'), 'expanding', 'immediately redirects to expanding');
      assertEq(h.pendingTimeoutCount(), 1, 'cancels prior minimize timeout');

      h.flushTimeouts();
      assertEq(h.q('.shell').getAttribute('data-focus-bar'), 'top', 'settles cleanly in full mode');
      assertEq(h.q('.shell').getAttribute('data-bar-anim'), null, 'clears animation attr');
      assertEq(h.q('.top-panel').style.transition, '', 'clears inline transition');
      assertEq(h.q('[data-focus-bar-slot]').style.minHeight, '', 'releases slot min-height');
    });
  });

  test('scroll events are coalesced with rAF and never trigger jitter loops while minimized', function () {
    var Store = isNode ? require('../js/store-repository.js') : root.PomodoIt.StoreRepository;
    withUiHarness({ data: Store.createDefaultData(), scrollY: 0, useRaf: true, useWaapi: true }, function (h) {
      var shell = h.q('.shell');
      var panel = h.q('.top-panel');

      // Rapid scroll events before next frame coalesce into a single rAF callback
      h.scrollToY(80);
      h.scrollToY(150);
      h.scrollToY(200);
      assertEq(h.pendingRafCount(), 1, 'coalesces multiple scroll events into 1 rAF');
      h.stepRafFrames(1);
      assertEq(shell.getAttribute('data-focus-bar'), 'minimized', 'minimizes once on next frame');
      assertEq(h.pendingRafCount(), 0, 'zero ongoing rAF loop after scroll check');

      if (typeof panel._getAnimations === 'function') {
        assertEq(panel._getAnimations().length, 1, 'one clean WAAPI entrance');
        panel._getAnimations()[0].finish();
      }

      // Scrolling further while already minimized must NOT start any jiggle loop or re-animate
      h.scrollToY(260);
      h.scrollToY(320);
      h.stepRafFrames(2);
      assertEq(shell.getAttribute('data-focus-bar'), 'minimized', 'remains minimized');
      assertEq(shell.getAttribute('data-jiggle'), null, 'never triggers scroll jitter attribute');
      assertEq(h.pendingRafCount(), 0, 'zero idle CPU / zero rAF jiggle loop');
      if (typeof panel._getAnimations === 'function') {
        assertEq(panel._getAnimations().length, 1, 'does not re-animate while already minimized');
      }

      // Pointerdown never triggers JS rAF jiggle loop either (CSS :active handles press feedback)
      h.pointerDown('.top-panel');
      assertEq(shell.getAttribute('data-jiggle'), null, 'tap never triggers JS jiggle attribute');
      assertEq(h.pendingRafCount(), 0, 'tap never spawns JS rAF loop');
    });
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
    suite: 'FocusBarLayout',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  });

  if (isNode) {
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\nFocusBarLayout: ' + (tests.length - failed) + '/' + tests.length + ' passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
