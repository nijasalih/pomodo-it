/* Zero-dependency behavioral tests for T3: AlertAudioService.
 * Run in Node (`node pomodo-it/tests/alert-audio.test.js`) or in any browser
 * via `pomodo-it/tests/test-runner.html`.
 */
(function (root) {
  'use strict';

  var isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  var AlertAudioService = isNode
    ? require('../js/alert-audio-service.js')
    : root.PomodoIt.AlertAudioService;

  function assert(cond, msg) {
    if (!cond) throw new Error('Assertion failed: ' + msg);
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
  }

  function assertArrEq(actual, expected, msg) {
    if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) {
      throw new Error(msg + ' — expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual));
    }
    for (var i = 0; i < expected.length; i++) {
      if (actual[i] !== expected[i]) {
        throw new Error(msg + ' at index ' + i + ' — expected: ' + JSON.stringify(expected[i]) + ', got: ' + JSON.stringify(actual[i]));
      }
    }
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

  function makeFakeAudioContext() {
    var created = {
      resumed: 0,
      closed: 0,
      oscillators: [],
      bufferSources: [],
      gains: [],
      filters: []
    };

    function FakeAudioContext() {
      this.state = 'suspended';
      this.currentTime = 1.0;
      this.sampleRate = 44100;
      this.destination = { kind: 'destination' };
      this._log = created;
    }

    FakeAudioContext.prototype.resume = function () {
      this.state = 'running';
      created.resumed++;
      return Promise.resolve();
    };

    FakeAudioContext.prototype.close = function () {
      this.state = 'closed';
      created.closed++;
      return Promise.resolve();
    };

    FakeAudioContext.prototype.createGain = function () {
      var node = {
        gain: makeFakeParam(1),
        connect: function () {},
        disconnect: function () {}
      };
      created.gains.push(node);
      return node;
    };

    FakeAudioContext.prototype.createOscillator = function () {
      var node = {
        type: 'sine',
        frequency: makeFakeParam(440),
        onended: null,
        started: false,
        stopped: false,
        connect: function () {},
        disconnect: function () {},
        start: function () { this.started = true; },
        stop: function () { this.stopped = true; }
      };
      created.oscillators.push(node);
      return node;
    };

    FakeAudioContext.prototype.createBiquadFilter = function () {
      var node = {
        type: 'lowpass',
        frequency: makeFakeParam(1000),
        Q: makeFakeParam(1),
        connect: function () {},
        disconnect: function () {}
      };
      created.filters.push(node);
      return node;
    };

    FakeAudioContext.prototype.createBuffer = function (channels, length, sampleRate) {
      var chData = new Array(length);
      for (var i = 0; i < length; i++) chData[i] = 0;
      return {
        numberOfChannels: channels,
        length: length,
        sampleRate: sampleRate,
        getChannelData: function () { return chData; }
      };
    };

    FakeAudioContext.prototype.createBufferSource = function () {
      var node = {
        buffer: null,
        loop: false,
        started: false,
        stopped: false,
        connect: function () {},
        disconnect: function () {},
        start: function () { this.started = true; },
        stop: function () { this.stopped = true; }
      };
      created.bufferSources.push(node);
      return node;
    };

    return { Ctor: FakeAudioContext, log: created };
  }

  function makeFakeTimers() {
    var nextId = 1;
    var timeouts = {};
    var intervals = {};
    return {
      timeouts: timeouts,
      intervals: intervals,
      setTimeout: function (fn) {
        var id = nextId++;
        timeouts[id] = fn;
        return id;
      },
      clearTimeout: function (id) {
        delete timeouts[id];
      },
      setInterval: function (fn, ms) {
        var id = nextId++;
        intervals[id] = { fn: fn, ms: ms };
        return id;
      },
      clearInterval: function (id) {
        delete intervals[id];
      }
    };
  }

  var tests = [];
  function test(name, fn) {
    tests.push({ name: name, fn: fn });
  }

  test('exposes expected CHIME_TONES and AMBIENT_KINDS catalogs', function () {
    assertArrEq(
      AlertAudioService.CHIME_TONES.map(function (t) { return t.id; }),
      ['bell', 'chime', 'pulse', 'bowl'],
      'chime tone ids'
    );
    assertArrEq(
      AlertAudioService.AMBIENT_KINDS.map(function (a) { return a.id; }),
      ['off', 'rain', 'brown', 'pink', 'white'],
      'ambient kind ids'
    );
  });

  test('degrades gracefully with no AudioContext, navigator, document, or Notification', function () {
    var svc = AlertAudioService.createInstance({});
    var caps = svc.capabilities();
    assertEq(caps.audio, false, 'audio false');
    assertEq(caps.vibrate, false, 'vibrate false');
    assertEq(caps.wakeLock, false, 'wakeLock false');
    assertEq(caps.notifications, false, 'notifications false');
    assertEq(caps.serviceWorker, false, 'serviceWorker false');
    assertEq(caps.fileProtocol, false, 'fileProtocol false');

    assertEq(svc.isFileProtocol(), false, 'not file protocol');
    assertEq(svc.unlock(), false, 'unlock no-op');
    assertEq(svc.previewTone('bell', 0.5, false), false, 'previewTone no-op');
    assertEq(svc.startAlarm('focus', { toneId: 'chime', volume: 0.7, fadeIn: true, repeat: false, vibrate: true }), true, 'startAlarm safe');
    svc.stopAlarm();
    assertEq(svc.setAmbient('rain', 0.5), 'off', 'setAmbient safe');
    assertEq(svc.updateTitle('25:00 — Focus'), false, 'updateTitle safe');
    svc.destroy();
  });

  test('detects capabilities accurately on HTTPS vs file://', function () {
    var fakeAudio = makeFakeAudioContext();
    var httpsSvc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      Notification: { permission: 'default' },
      location: { protocol: 'https:' },
      navigator: {
        vibrate: function () {},
        wakeLock: { request: function () { return Promise.resolve(null); } },
        serviceWorker: { register: function () { return Promise.resolve(); } }
      }
    });
    var httpsCaps = httpsSvc.capabilities();
    assertEq(httpsCaps.audio, true, 'https audio');
    assertEq(httpsCaps.vibrate, true, 'https vibrate');
    assertEq(httpsCaps.wakeLock, true, 'https wakeLock');
    assertEq(httpsCaps.notifications, true, 'https notifications');
    assertEq(httpsCaps.serviceWorker, true, 'https serviceWorker');
    assertEq(httpsCaps.fileProtocol, false, 'https fileProtocol');

    var fileSvc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      Notification: { permission: 'default' },
      location: { protocol: 'file:' },
      navigator: {
        vibrate: function () {},
        serviceWorker: { register: function () { return Promise.resolve(); } }
      }
    });
    var fileCaps = fileSvc.capabilities();
    assertEq(fileCaps.audio, true, 'file audio');
    assertEq(fileCaps.vibrate, true, 'file vibrate');
    assertEq(fileCaps.serviceWorker, false, 'file serviceWorker disabled');
    assertEq(fileCaps.fileProtocol, true, 'file fileProtocol true');
  });

  test('fires distinct vibration patterns for focus end vs break end and cancels on stopAlarm', function () {
    var calls = [];
    var timers = makeFakeTimers();
    var fakeAudio = makeFakeAudioContext();
    var svc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      navigator: {
        vibrate: function (pattern) { calls.push(pattern); }
      },
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval
    });

    svc.startAlarm('focus', { toneId: 'bell', volume: 0.7, repeat: true, vibrate: true });
    svc.stopAlarm();
    svc.startAlarm('shortBreak', { toneId: 'chime', volume: 0.7, repeat: false, vibrate: true });
    svc.stopAlarm();
    svc.startAlarm('longBreak', { toneId: 'bowl', volume: 0.7, repeat: false, vibrate: true });
    svc.stopAlarm();

    assert(calls.length >= 6, 'expected start+cancel calls');
    var focusPat = calls[0];
    var cancel1 = calls[1];
    var shortPat = calls[2];
    var longPat = calls[4];

    assert(Array.isArray(focusPat) && focusPat.length > 0, 'focus pattern array');
    assert(Array.isArray(shortPat) && shortPat.length > 0, 'shortBreak pattern array');
    assertArrEq(shortPat, longPat, 'shortBreak and longBreak share break pattern');
    assert(JSON.stringify(focusPat) !== JSON.stringify(shortPat), 'focus pattern differs from break pattern');
    assertEq(cancel1, 0, 'stopAlarm calls vibrate(0)');
    assertEq(Object.keys(timers.intervals).length, 0, 'repeat timer cleared on stopAlarm');
  });

  test('repeat-until-dismissed schedules ~4s interval and stops cleanly on stopAlarm', function () {
    var timers = makeFakeTimers();
    var fakeAudio = makeFakeAudioContext();
    var svc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval
    });

    svc.startAlarm('focus', { toneId: 'pulse', volume: 0.6, fadeIn: true, repeat: true, vibrate: false });
    var ids = Object.keys(timers.intervals);
    assertEq(ids.length, 1, 'one repeat interval active');
    assertEq(timers.intervals[ids[0]].ms, 4000, 'repeat interval is 4000ms');

    var oscBefore = fakeAudio.log.oscillators.length;
    assert(oscBefore > 0, 'initial chime created oscillators');
    timers.intervals[ids[0]].fn();
    assert(fakeAudio.log.oscillators.length > oscBefore, 'repeat tick plays chime again');

    svc.stopAlarm();
    assertEq(Object.keys(timers.intervals).length, 0, 'repeat cleared after stopAlarm');
    svc.destroy();
  });

  test('ambient auto-pause decision matrix honors focus awaiting_start, breaks, and off', function () {
    var fakeAudio = makeFakeAudioContext();
    var timers = makeFakeTimers();
    var svc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });

    // autoPauseOnBreak = true
    assertEq(svc.syncAmbientForPhase('focus', 'running', true, 'rain', 0.5), 'rain', 'focus running plays');
    assertEq(svc.syncAmbientForPhase('focus', 'awaiting_start', true, 'rain', 0.5), 'rain', 'focus awaiting_start stays active');
    assertEq(svc.syncAmbientForPhase('shortBreak', 'running', true, 'rain', 0.5), 'off', 'shortBreak running pauses');
    assertEq(svc.syncAmbientForPhase('shortBreak', 'awaiting_start', true, 'rain', 0.5), 'off', 'shortBreak awaiting_start paused');
    assertEq(svc.syncAmbientForPhase('longBreak', 'running', true, 'brown', 0.5), 'off', 'longBreak running pauses');
    assertEq(svc.syncAmbientForPhase('focus', 'running', true, 'brown', 0.5), 'brown', 'next focus running auto-resumes');

    // desiredKind === 'off' stays off everywhere
    assertEq(svc.syncAmbientForPhase('focus', 'running', true, 'off', 0.5), 'off', 'off stays off in focus running');
    assertEq(svc.syncAmbientForPhase('focus', 'awaiting_start', true, 'off', 0.5), 'off', 'off stays off in focus awaiting_start');
    assertEq(svc.syncAmbientForPhase('shortBreak', 'running', false, 'off', 0.5), 'off', 'off stays off even when autoPause off');

    // autoPauseOnBreak = false keeps sound during breaks
    assertEq(svc.syncAmbientForPhase('shortBreak', 'running', false, 'pink', 0.4), 'pink', 'shortBreak plays when autoPause disabled');
    assertEq(svc.syncAmbientForPhase('longBreak', 'running', false, 'white', 0.4), 'white', 'longBreak plays when autoPause disabled');

    svc.destroy();
  });

  test('unlock resumes suspended AudioContext and updateTitle writes document.title', function () {
    var fakeAudio = makeFakeAudioContext();
    var doc = { title: 'Initial' };
    var svc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      document: doc
    });

    assertEq(svc.unlock(), true, 'unlock succeeds');
    assertEq(fakeAudio.log.resumed, 1, 'suspended AudioContext resumed');
    assertEq(svc.updateTitle('24:59 • Focus'), true, 'updateTitle returns true');
    assertEq(doc.title, '24:59 • Focus', 'document.title updated');
    svc.destroy();
    assertEq(fakeAudio.log.closed, 1, 'destroy closes AudioContext');
  });

  test('wake lock tracks desired state and reacquires only while active and running', function () {
    var requestCount = 0;
    var doc = { visibilityState: 'visible' };
    var svc = AlertAudioService.createInstance({
      document: doc,
      navigator: {
        wakeLock: {
          request: function (type) {
            assertEq(type, 'screen', 'wake lock type is screen');
            requestCount++;
            return Promise.resolve({
              released: false,
              addEventListener: function () {},
              release: function () {
                this.released = true;
                return Promise.resolve();
              }
            });
          }
        }
      }
    });

    svc.setWakeLock(true);
    assertEq(requestCount, 1, 'initial wake lock requested');
    svc.reacquireWakeLockIfActive(false);
    assertEq(requestCount, 1, 'does not reacquire when not running');
    svc.setWakeLock(false);
    svc.reacquireWakeLockIfActive(true);
    assertEq(requestCount, 1, 'does not reacquire when disabled');

    // Hidden tab skips wake lock request cleanly
    doc.visibilityState = 'hidden';
    svc.setWakeLock(true);
    assertEq(requestCount, 1, 'does not request wake lock while document hidden');

    // Synchronous throw in wakeLock.request degrades without throwing
    var throwingSvc = AlertAudioService.createInstance({
      document: { visibilityState: 'visible' },
      navigator: {
        wakeLock: {
          request: function () { throw new Error('NotAllowedError'); }
        }
      }
    });
    throwingSvc.setWakeLock(true);
    throwingSvc.destroy();
  });

  test('setAmbient builds looping buffer source and pauses cleanly at volume 0', function () {
    var fakeAudio = makeFakeAudioContext();
    var timers = makeFakeTimers();
    var svc = AlertAudioService.createInstance({
      AudioContext: fakeAudio.Ctor,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    });

    assertEq(svc.setAmbient('rain', 0.6), 'rain', 'rain starts');
    assertEq(fakeAudio.log.bufferSources.length, 1, 'created one noise buffer source');
    assertEq(fakeAudio.log.bufferSources[0].loop, true, 'noise buffer loops');
    assertEq(fakeAudio.log.bufferSources[0].started, true, 'noise buffer started');
    assert(fakeAudio.log.filters.length >= 2, 'rain applies highpass and lowpass filters');

    assertEq(svc.setAmbient('rain', 0), 'off', 'volume 0 stops ambient');
    svc.destroy();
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
    name: 'T3: AlertAudioService',
    total: tests.length,
    passed: tests.length - failed,
    failed: failed,
    results: results
  };

  root.PomodoItTestSuites = root.PomodoItTestSuites || [];
  root.PomodoItTestSuites.push(suiteResult);

  if (isNode) {
    console.log('[' + suiteResult.name + ']');
    results.forEach(function (r) {
      console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.error ? '\n      ' + r.error : ''));
    });
    console.log('\n' + suiteResult.passed + '/' + suiteResult.total + ' tests passed');
    if (failed > 0) process.exit(1);
  }
})(typeof window !== 'undefined' ? window : globalThis);
