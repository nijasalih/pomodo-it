/* Pomodo It — AlertAudioService (T3)
 * Client-side Web Audio alarms & ambient soundscapes, Vibration API,
 * Screen Wake Lock, Web Notifications / Service Worker action bridge,
 * and document.title sync with graceful degradation (including file://).
 *
 * Classic ordered IIFE attached to window.PomodoIt.AlertAudioService.
 * Zero ES import/export, zero external URLs or audio files.
 */
(function (root) {
  'use strict';

  var CHIME_TONES = [
    { id: 'bell', label: 'Soft Bell' },
    { id: 'chime', label: 'Warm Chime' },
    { id: 'pulse', label: 'Crisp Pulse' },
    { id: 'bowl', label: 'Singing Bowl' }
  ];

  var AMBIENT_KINDS = [
    { id: 'off', label: 'Off' },
    { id: 'rain', label: 'Rain' },
    { id: 'brown', label: 'Brown' },
    { id: 'pink', label: 'Pink' },
    { id: 'white', label: 'White' }
  ];

  var VALID_AMBIENT = { off: true, rain: true, brown: true, pink: true, white: true };
  var ALARM_REPEAT_MS = 4000;
  var VIBRATE_FOCUS_END = [220, 100, 220, 100, 420];
  var VIBRATE_BREAK_END = [140, 90, 140];
  var VIBRATE_EYE_REST_DONE = [180, 90, 180];

  function clamp(value, min, max, fallback) {
    var num = typeof value === 'number' ? value : Number(value);
    if (!isFinite(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function resolveAmbientKind(phase, phaseStatus, autoPauseOnBreak, desiredKind) {
    var kind = desiredKind && VALID_AMBIENT[desiredKind] ? desiredKind : 'off';
    if (kind === 'off') return 'off';
    if (autoPauseOnBreak && (phase === 'shortBreak' || phase === 'longBreak')) {
      return 'off';
    }
    return kind;
  }

  function getVibratePattern(phase) {
    return phase === 'focus' ? VIBRATE_FOCUS_END.slice() : VIBRATE_BREAK_END.slice();
  }

  function safeCall(fn) {
    try {
      return fn();
    } catch (_err) {
      return undefined;
    }
  }

  function safeCatch(promise) {
    if (promise && typeof promise.catch === 'function') {
      promise.catch(function () {});
    }
    return promise;
  }

  function rampGain(param, target, now, durationSec) {
    if (!param) return;
    safeCall(function () {
      var dur = Math.max(0.01, durationSec || 0.15);
      if (typeof param.cancelScheduledValues === 'function') {
        param.cancelScheduledValues(now);
      }
      if (typeof param.setValueAtTime === 'function') {
        var current = typeof param.value === 'number' ? param.value : target;
        param.setValueAtTime(current, now);
      }
      if (typeof param.linearRampToValueAtTime === 'function') {
        param.linearRampToValueAtTime(target, now + dur);
      } else {
        param.value = target;
      }
    });
  }

  function createNoiseBuffer(ctx, kind) {
    var sampleRate = ctx.sampleRate || 44100;
    var seconds = kind === 'rain' ? 4 : 3;
    var length = Math.max(1024, Math.floor(sampleRate * seconds));
    var buffer = ctx.createBuffer(1, length, sampleRate);
    var data = buffer.getChannelData(0);
    var i;

    if (kind === 'white') {
      for (i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.45;
      }
    } else if (kind === 'brown') {
      var lastOut = 0;
      for (i = 0; i < length; i++) {
        var whiteB = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * whiteB) / 1.02;
        data[i] = lastOut * 2.6;
      }
    } else {
      // Paul Kellet refined pink noise (used for both 'pink' and 'rain' bed)
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (i = 0; i < length; i++) {
        var whiteP = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + whiteP * 0.0555179;
        b1 = 0.99332 * b1 + whiteP * 0.0750759;
        b2 = 0.96900 * b2 + whiteP * 0.1538520;
        b3 = 0.86650 * b3 + whiteP * 0.3104856;
        b4 = 0.55000 * b4 + whiteP * 0.5329522;
        b5 = -0.7616 * b5 - whiteP * 0.0168980;
        var pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + whiteP * 0.5362;
        b6 = whiteP * 0.115926;
        data[i] = pink * 0.08;
      }
      if (kind === 'rain') {
        // Blend soft filtered droplets into the pink bed for gentle rain texture
        var drop = 0;
        for (i = 0; i < length; i++) {
          if (Math.random() < 0.0022) {
            drop = (Math.random() * 0.55 + 0.25) * (Math.random() < 0.5 ? 1 : -1);
          } else {
            drop *= 0.88;
          }
          data[i] = data[i] * 1.15 + drop * 0.18;
        }
      }
    }

    return buffer;
  }

  function ambientScale(kind) {
    if (kind === 'white') return 0.22;
    if (kind === 'pink') return 0.42;
    if (kind === 'brown') return 0.55;
    if (kind === 'rain') return 0.6;
    return 0.0;
  }

  function createInstance(env) {
    var host = env || root || {};

    var audioCtx = null;
    var alarmRunning = false;
    var alarmIntervalId = null;
    var activeAlarmOscs = [];
    var activeAlarmGains = [];

    var activeAmbientKind = 'off';
    var ambientVolume = 0.45;
    var ambientNodes = [];
    var ambientGainNode = null;
    var ambientStopTimer = null;
    var ambientGeneration = 0;

    var wakeLockDesired = false;
    var wakeLockSentinel = null;

    function getNav() {
      return host.navigator || null;
    }

    function getDoc() {
      return host.document || null;
    }

    function getLoc() {
      return host.location || null;
    }

    function getAudioCtor() {
      return host.AudioContext || host.webkitAudioContext || null;
    }

    function getNotificationCtor() {
      return host.Notification || null;
    }

    function setTimer(fn, ms) {
      var st = host.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
      return st ? st(fn, ms) : null;
    }

    function clearTimer(id) {
      if (id === null || id === undefined) return;
      var ct = host.clearTimeout || (typeof clearTimeout === 'function' ? clearTimeout : null);
      if (ct) safeCall(function () { ct(id); });
    }

    function setRepeat(fn, ms) {
      var si = host.setInterval || (typeof setInterval === 'function' ? setInterval : null);
      return si ? si(fn, ms) : null;
    }

    function clearRepeat(id) {
      if (id === null || id === undefined) return;
      var ci = host.clearInterval || (typeof clearInterval === 'function' ? clearInterval : null);
      if (ci) safeCall(function () { ci(id); });
    }

    function isFileProtocol() {
      var loc = getLoc();
      return Boolean(loc && loc.protocol === 'file:');
    }

    function capabilities() {
      var nav = getNav();
      return {
        audio: Boolean(getAudioCtor()),
        vibrate: Boolean(nav && typeof nav.vibrate === 'function'),
        wakeLock: Boolean(nav && nav.wakeLock && typeof nav.wakeLock.request === 'function'),
        notifications: Boolean(getNotificationCtor()),
        serviceWorker: Boolean(
          nav &&
          nav.serviceWorker &&
          typeof nav.serviceWorker.register === 'function' &&
          !isFileProtocol()
        ),
        fileProtocol: isFileProtocol()
      };
    }

    function ensureContext() {
      var Ctor = getAudioCtor();
      if (!Ctor) return null;
      if (audioCtx && audioCtx.state === 'closed') {
        audioCtx = null;
      }
      if (!audioCtx) {
        try {
          audioCtx = new Ctor();
        } catch (_err) {
          audioCtx = null;
          return null;
        }
      }
      return audioCtx;
    }

    function unlock() {
      var ctx = ensureContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        safeCall(function () {
          safeCatch(ctx.resume());
        });
      }
      return true;
    }

    function trackAlarmOsc(osc) {
      activeAlarmOscs.push(osc);
      osc.onended = function () {
        var idx = activeAlarmOscs.indexOf(osc);
        if (idx >= 0) activeAlarmOscs.splice(idx, 1);
      };
    }

    function scheduleVoice(ctx, master, type, freq, startAt, peakGain, attackSec, decaySec) {
      safeCall(function () {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, startAt);

        var safePeak = Math.max(0.0002, peakGain);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(safePeak, startAt + Math.max(0.01, attackSec));
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + Math.max(0.05, attackSec + decaySec));

        osc.connect(gain);
        gain.connect(master);
        trackAlarmOsc(osc);
        osc.start(startAt);
        osc.stop(startAt + attackSec + decaySec + 0.08);
      });
    }

    function playTone(toneId, volume, fadeIn) {
      var ctx = ensureContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        safeCall(function () {
          safeCatch(ctx.resume());
        });
      }

      var vol = clamp(volume, 0, 1, 0.7);
      if (vol <= 0) return false;

      var now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
      var master;
      try {
        master = ctx.createGain();
        master.gain.setValueAtTime(vol, now);
        master.connect(ctx.destination);
      } catch (_err) {
        return false;
      }

      activeAlarmGains.push(master);
      var attack = fadeIn ? 0.35 : 0.02;
      var tone = toneId || 'bell';
      var cleanupMs = 2600;

      if (tone === 'chime') {
        scheduleVoice(ctx, master, 'sine', 523.25, now, 0.42, attack, 1.05);
        scheduleVoice(ctx, master, 'triangle', 659.25, now + 0.11, 0.28, attack, 1.05);
        scheduleVoice(ctx, master, 'sine', 783.99, now + 0.22, 0.34, attack, 1.25);
        cleanupMs = 2100;
      } else if (tone === 'pulse') {
        var pulseAttack = fadeIn ? 0.12 : 0.012;
        scheduleVoice(ctx, master, 'sine', 880.0, now, 0.36, pulseAttack, 0.18);
        scheduleVoice(ctx, master, 'triangle', 1174.66, now + 0.22, 0.28, pulseAttack, 0.22);
        cleanupMs = 900;
      } else if (tone === 'bowl') {
        var bowlAttack = fadeIn ? 0.65 : 0.14;
        scheduleVoice(ctx, master, 'sine', 293.66, now, 0.45, bowlAttack, 2.2);
        scheduleVoice(ctx, master, 'sine', 296.0, now, 0.25, bowlAttack, 2.15);
        scheduleVoice(ctx, master, 'sine', 587.33, now, 0.14, bowlAttack * 0.9, 1.65);
        cleanupMs = 3100;
      } else {
        // Default: 'bell' (Soft Bell)
        scheduleVoice(ctx, master, 'sine', 523.25, now, 0.46, attack, 1.35);
        scheduleVoice(ctx, master, 'sine', 1046.5, now, 0.16, attack * 0.6, 0.9);
        scheduleVoice(ctx, master, 'sine', 1567.98, now, 0.08, attack * 0.4, 0.55);
        cleanupMs = 1900;
      }

      setTimer(function () {
        var gIdx = activeAlarmGains.indexOf(master);
        if (gIdx >= 0) activeAlarmGains.splice(gIdx, 1);
        safeCall(function () { master.disconnect(); });
      }, cleanupMs);

      return true;
    }

    function previewTone(toneId, volume, fadeIn) {
      unlock();
      return playTone(toneId || 'bell', volume, Boolean(fadeIn));
    }

    function notifyCue(opts) {
      var options = opts && typeof opts === 'object' ? opts : {};
      var playSound = options.sound !== false;
      var doVibrate = options.vibrate !== false;
      var playedSound = false;
      var vibrated = false;

      if (playSound) {
        unlock();
        var vol = clamp(options.volume, 0, 1, 0.7);
        if (vol > 0) {
          playedSound = playTone(options.toneId || 'chime', vol, Boolean(options.fadeIn));
        }
      }

      if (doVibrate) {
        var nav = getNav();
        if (nav && typeof nav.vibrate === 'function') {
          safeCall(function () {
            var pattern = Array.isArray(options.pattern)
              ? options.pattern.slice()
              : VIBRATE_EYE_REST_DONE.slice();
            nav.vibrate(pattern);
            vibrated = true;
          });
        }
      }

      return { sound: playedSound, vibrate: vibrated };
    }

    function fireVibration(phase) {
      var nav = getNav();
      if (!nav || typeof nav.vibrate !== 'function') return false;
      var ok = false;
      safeCall(function () {
        nav.vibrate(getVibratePattern(phase));
        ok = true;
      });
      return ok;
    }

    function scheduleNodeDisconnect(node, delayMs) {
      setTimer(function () {
        safeCall(function () { node.disconnect(); });
      }, delayMs);
    }

    function stopAlarm() {
      alarmRunning = false;
      clearRepeat(alarmIntervalId);
      alarmIntervalId = null;

      var ctx = audioCtx;
      var now = ctx && typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;

      while (activeAlarmGains.length) {
        var gain = activeAlarmGains.pop();
        safeCall(function () {
          rampGain(gain.gain, 0.0001, now, 0.03);
        });
        scheduleNodeDisconnect(gain, 45);
      }

      while (activeAlarmOscs.length) {
        var osc = activeAlarmOscs.pop();
        safeCall(function () {
          osc.onended = null;
          osc.stop(now + 0.04);
        });
        scheduleNodeDisconnect(osc, 50);
      }

      var nav = getNav();
      if (nav && typeof nav.vibrate === 'function') {
        safeCall(function () { nav.vibrate(0); });
      }
    }

    function startAlarm(phase, opts) {
      stopAlarm();
      var options = opts && typeof opts === 'object' ? opts : {};
      var toneId = options.toneId || 'bell';
      var volume = clamp(options.volume, 0, 1, 0.7);
      var fadeIn = Boolean(options.fadeIn);
      var repeat = Boolean(options.repeat);
      var vibrate = options.vibrate !== false;

      alarmRunning = true;

      function triggerOnce() {
        if (!alarmRunning) return;
        playTone(toneId, volume, fadeIn);
        if (vibrate) {
          fireVibration(phase);
        }
      }

      triggerOnce();
      if (repeat) {
        alarmIntervalId = setRepeat(triggerOnce, ALARM_REPEAT_MS);
      }
      return true;
    }

    function teardownAmbientNodes() {
      while (ambientNodes.length) {
        var node = ambientNodes.pop();
        safeCall(function () {
          if (typeof node.stop === 'function') node.stop();
        });
        safeCall(function () {
          if (typeof node.disconnect === 'function') node.disconnect();
        });
      }
      if (ambientGainNode) {
        var g = ambientGainNode;
        ambientGainNode = null;
        safeCall(function () { g.disconnect(); });
      }
      activeAmbientKind = 'off';
    }

    function setAmbient(kind, volume) {
      var normalizedKind = kind && VALID_AMBIENT[kind] ? kind : 'off';
      var vol = clamp(volume, 0, 1, ambientVolume);
      ambientVolume = vol;

      if (ambientStopTimer !== null) {
        clearTimer(ambientStopTimer);
        ambientStopTimer = null;
      }

      if (normalizedKind === 'off' || vol <= 0) {
        if (!ambientGainNode) {
          activeAmbientKind = 'off';
          return 'off';
        }
        var ctxStop = audioCtx;
        var nowStop = ctxStop && typeof ctxStop.currentTime === 'number' ? ctxStop.currentTime : 0;
        var gen = ++ambientGeneration;
        rampGain(ambientGainNode.gain, 0.0001, nowStop, 0.16);
        activeAmbientKind = 'off';
        ambientStopTimer = setTimer(function () {
          ambientStopTimer = null;
          if (gen === ambientGeneration) {
            teardownAmbientNodes();
          }
        }, 190);
        return 'off';
      }

      var ctx = ensureContext();
      if (!ctx) {
        activeAmbientKind = 'off';
        return 'off';
      }
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        safeCall(function () {
          safeCatch(ctx.resume());
        });
      }

      var targetGain = vol * ambientScale(normalizedKind);
      var now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;

      if (activeAmbientKind === normalizedKind && ambientGainNode) {
        rampGain(ambientGainNode.gain, targetGain, now, 0.16);
        return normalizedKind;
      }

      ambientGeneration++;
      teardownAmbientNodes();

      try {
        var buffer = createNoiseBuffer(ctx, normalizedKind);
        var source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;

        var master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, now);

        var tail = source;
        ambientNodes.push(source);

        if (normalizedKind === 'rain' && typeof ctx.createBiquadFilter === 'function') {
          var hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(220, now);

          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(1600, now);
          if (hp.Q) hp.Q.setValueAtTime(0.5, now);
          if (lp.Q) lp.Q.setValueAtTime(0.7, now);

          source.connect(hp);
          hp.connect(lp);
          ambientNodes.push(hp, lp);
          tail = lp;

          // Subtle slow rainfall swell via LFO on filter cutoff
          if (typeof ctx.createOscillator === 'function') {
            var lfo = ctx.createOscillator();
            var lfoDepth = ctx.createGain();
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(0.14, now);
            lfoDepth.gain.setValueAtTime(420, now);
            lfo.connect(lfoDepth);
            lfoDepth.connect(lp.frequency);
            lfo.start(now);
            ambientNodes.push(lfo, lfoDepth);
          }
        } else if (normalizedKind === 'brown' && typeof ctx.createBiquadFilter === 'function') {
          var brownLp = ctx.createBiquadFilter();
          brownLp.type = 'lowpass';
          brownLp.frequency.setValueAtTime(480, now);
          source.connect(brownLp);
          ambientNodes.push(brownLp);
          tail = brownLp;
        } else if (normalizedKind === 'pink' && typeof ctx.createBiquadFilter === 'function') {
          var pinkLp = ctx.createBiquadFilter();
          pinkLp.type = 'lowpass';
          pinkLp.frequency.setValueAtTime(2400, now);
          source.connect(pinkLp);
          ambientNodes.push(pinkLp);
          tail = pinkLp;
        }

        tail.connect(master);
        master.connect(ctx.destination);
        source.start(now);

        ambientGainNode = master;
        activeAmbientKind = normalizedKind;
        rampGain(master.gain, targetGain, now, 0.25);
        return normalizedKind;
      } catch (_err) {
        teardownAmbientNodes();
        return 'off';
      }
    }

    function syncAmbientForPhase(phase, phaseStatus, autoPauseOnBreak, desiredKind, volume) {
      var effectiveKind = resolveAmbientKind(phase, phaseStatus, Boolean(autoPauseOnBreak), desiredKind);
      setAmbient(effectiveKind, volume);
      return effectiveKind;
    }

    function releaseWakeLock() {
      var sentinel = wakeLockSentinel;
      wakeLockSentinel = null;
      if (!sentinel || typeof sentinel.release !== 'function') {
        return Promise.resolve(true);
      }
      try {
        var res = sentinel.release();
        return Promise.resolve(res).then(function () { return true; }, function () { return false; });
      } catch (_err) {
        return Promise.resolve(false);
      }
    }

    function requestWakeLock() {
      var nav = getNav();
      if (!nav || !nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
        return Promise.resolve(false);
      }
      var doc = getDoc();
      if (doc && doc.visibilityState && doc.visibilityState !== 'visible') {
        return Promise.resolve(false);
      }
      if (wakeLockSentinel && !wakeLockSentinel.released) {
        return Promise.resolve(true);
      }
      try {
        return Promise.resolve(nav.wakeLock.request('screen')).then(function (sentinel) {
          if (!sentinel) return false;
          if (!wakeLockDesired) {
            safeCall(function () { safeCatch(sentinel.release()); });
            return false;
          }
          wakeLockSentinel = sentinel;
          if (typeof sentinel.addEventListener === 'function') {
            safeCall(function () {
              sentinel.addEventListener('release', function () {
                if (wakeLockSentinel === sentinel) {
                  wakeLockSentinel = null;
                }
              });
            });
          }
          return true;
        }, function () {
          return false;
        });
      } catch (_err) {
        return Promise.resolve(false);
      }
    }

    function setWakeLock(enabled) {
      wakeLockDesired = Boolean(enabled);
      if (wakeLockDesired) {
        return requestWakeLock();
      }
      return releaseWakeLock();
    }

    function reacquireWakeLockIfActive(isRunning) {
      if (wakeLockDesired && Boolean(isRunning)) {
        return requestWakeLock();
      }
      return Promise.resolve(false);
    }

    function requestNotificationPermission() {
      var Notif = getNotificationCtor();
      if (!Notif) return Promise.resolve('unsupported');
      if (Notif.permission === 'granted' || Notif.permission === 'denied') {
        return Promise.resolve(Notif.permission);
      }
      if (typeof Notif.requestPermission !== 'function') {
        return Promise.resolve(Notif.permission || 'default');
      }
      try {
        return new Promise(function (resolve) {
          var settled = false;
          function done(result) {
            if (settled) return;
            settled = true;
            resolve(result || Notif.permission || 'default');
          }
          var maybePromise = Notif.requestPermission(done);
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(done, function () { done(Notif.permission || 'denied'); });
          }
        });
      } catch (_err) {
        return Promise.resolve(Notif.permission || 'denied');
      }
    }

    function notifyPhaseEnd(phase, nextPhase) {
      var Notif = getNotificationCtor();
      if (!Notif || Notif.permission !== 'granted') {
        return Promise.resolve(false);
      }

      var isFocusEnd = phase === 'focus';
      var advanceTitle = isFocusEnd
        ? (nextPhase === 'longBreak' ? 'Start Long Break' : 'Start Break')
        : 'Start Focus';
      var title = isFocusEnd
        ? 'Focus session complete'
        : ((phase === 'longBreak' ? 'Long break' : 'Short break') + ' complete');
      var body = isFocusEnd
        ? ('Time for a ' + (nextPhase === 'longBreak' ? 'long break' : 'short break') + '.')
        : 'Ready to start your next focus session.';

      var swOptions = {
        body: body,
        tag: 'pomodo-it-phase-end',
        renotify: true,
        requireInteraction: true,
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
        actions: [
          { action: 'advance', title: advanceTitle },
          { action: 'dismiss', title: 'Dismiss' },
          { action: 'extend5', title: '+5 min' }
        ],
        data: {
          phase: phase,
          nextPhase: nextPhase || null
        }
      };

      function fallbackNotify() {
        try {
          var n = new Notif(title, {
            body: body,
            tag: 'pomodo-it-phase-end',
            icon: './icons/icon-192.png'
          });
          return Boolean(n);
        } catch (_err) {
          return false;
        }
      }

      var nav = getNav();
      if (
        !isFileProtocol() &&
        nav &&
        nav.serviceWorker &&
        nav.serviceWorker.ready &&
        typeof nav.serviceWorker.ready.then === 'function'
      ) {
        return nav.serviceWorker.ready.then(function (reg) {
          if (reg && typeof reg.showNotification === 'function') {
            return Promise.resolve(reg.showNotification(title, swOptions)).then(
              function () { return true; },
              function () { return fallbackNotify(); }
            );
          }
          return fallbackNotify();
        }, function () {
          return fallbackNotify();
        });
      }

      return Promise.resolve(fallbackNotify());
    }

    function updateTitle(label) {
      var doc = getDoc();
      if (!doc) return false;
      var ok = false;
      safeCall(function () {
        doc.title = String(label || 'Pomodo It');
        ok = true;
      });
      return ok;
    }

    function destroy() {
      stopAlarm();
      if (ambientStopTimer !== null) {
        clearTimer(ambientStopTimer);
        ambientStopTimer = null;
      }
      ambientGeneration++;
      teardownAmbientNodes();
      wakeLockDesired = false;
      releaseWakeLock();
      if (audioCtx) {
        var ctx = audioCtx;
        audioCtx = null;
        safeCall(function () {
          if (typeof ctx.close === 'function') {
            safeCatch(ctx.close());
          }
        });
      }
    }

    return {
      CHIME_TONES: CHIME_TONES,
      AMBIENT_KINDS: AMBIENT_KINDS,
      unlock: unlock,
      previewTone: previewTone,
      notifyCue: notifyCue,
      startAlarm: startAlarm,
      stopAlarm: stopAlarm,
      setAmbient: setAmbient,
      syncAmbientForPhase: syncAmbientForPhase,
      setWakeLock: setWakeLock,
      reacquireWakeLockIfActive: reacquireWakeLockIfActive,
      requestNotificationPermission: requestNotificationPermission,
      notifyPhaseEnd: notifyPhaseEnd,
      updateTitle: updateTitle,
      isFileProtocol: isFileProtocol,
      capabilities: capabilities,
      destroy: destroy
    };
  }

  var api = createInstance(root);
  api.createInstance = createInstance;

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.AlertAudioService = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
