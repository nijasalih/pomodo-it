/* Pomodo It — GuidedBreak (T5)
 * Recovery widgets: 20-20-20 eye rest mini-timer, stretch/posture prompts,
 * daily hydration tracker, and guided breathing pacer (Box 4-4-4-4 & 4-7-8).
 * Classic ordered IIFE attached to window.PomodoIt.GuidedBreak.
 */
(function (root) {
  'use strict';

  var EYE_REST_SEC = 20;
  var DEFAULT_HYDRATION_TARGET = 8;

  var STRETCH_PROMPTS = [
    {
      id: 'neck-roll',
      sprite: './icons/exercises/neck-roll.jpg',
      title: 'Neck Roll',
      instruction: 'Drop your chin gently toward your chest and roll ear-to-ear slowly.',
      duration: '30s'
    },
    {
      id: 'shoulder-shrugs',
      sprite: './icons/exercises/shoulder-shrugs.jpg',
      title: 'Shoulder Shrugs',
      instruction: 'Lift both shoulders to your ears, hold briefly, then drop and exhale.',
      duration: '20s'
    },
    {
      id: 'wrist-stretch',
      sprite: './icons/exercises/wrist-stretch.jpg',
      title: 'Wrist Extensor Stretch',
      instruction: 'Extend one arm straight with palm up and gently pull fingers back.',
      duration: '30s'
    },
    {
      id: 'spinal-twist',
      sprite: './icons/exercises/spinal-twist.jpg',
      title: 'Seated Spinal Twist',
      instruction: 'Sit tall, place one hand on the opposite knee, and rotate slowly.',
      duration: '30s'
    },
    {
      id: 'chest-opener',
      sprite: './icons/exercises/chest-opener.jpg',
      title: 'Chest Opener',
      instruction: 'Clasp hands behind your back, draw shoulder blades together, and breathe.',
      duration: '25s'
    },
    {
      id: 'posture-reset',
      sprite: './icons/exercises/posture-reset.jpg',
      title: 'Posture Reset',
      instruction: 'Plant feet flat, relax your jaw, and align your ears over your shoulders.',
      duration: '15s'
    },
    {
      id: 'calf-stretch',
      sprite: './icons/exercises/calf-stretch.jpg',
      title: 'Standing Calf Stretch',
      instruction: 'Step one foot back, press the heel down, and switch sides halfway.',
      duration: '40s'
    },
    {
      id: 'upper-back-reach',
      sprite: './icons/exercises/upper-back-reach.jpg',
      title: 'Upper Back Reach',
      instruction: 'Interlace fingers in front, round your upper back, and press palms forward.',
      duration: '20s'
    }
  ];

  var BREATH_PATTERNS = {
    box: {
      id: 'box',
      label: 'Box 4-4-4-4',
      steps: [
        { label: 'Inhale', sec: 4, scale: 1.35 },
        { label: 'Hold', sec: 4, scale: 1.35 },
        { label: 'Exhale', sec: 4, scale: 0.85 },
        { label: 'Hold', sec: 4, scale: 0.85 }
      ]
    },
    calm: {
      id: 'calm',
      label: '4-7-8 Calm',
      steps: [
        { label: 'Inhale', sec: 4, scale: 1.35 },
        { label: 'Hold', sec: 7, scale: 1.35 },
        { label: 'Exhale', sec: 8, scale: 0.85 }
      ]
    }
  };

  function resolvePattern(patternId) {
    if (patternId && Object.prototype.hasOwnProperty.call(BREATH_PATTERNS, patternId)) {
      return BREATH_PATTERNS[patternId];
    }
    return BREATH_PATTERNS.box;
  }

  function getPatternDurationSec(pattern) {
    var total = 0;
    for (var i = 0; i < pattern.steps.length; i++) {
      total += pattern.steps[i].sec;
    }
    return total;
  }

  /**
   * Pure breathing state helper.
   * @param {string} patternId - 'box' | 'calm'
   * @param {number} elapsedSec - Seconds elapsed since pacing started (>= 0)
   * @returns {{ stepLabel: string, stepRemainingSec: number, cycleProgress: number, scale: number }}
   */
  function getBreathState(patternId, elapsedSec) {
    var pattern = resolvePattern(patternId);
    var totalSec = getPatternDurationSec(pattern);
    var safeElapsed = typeof elapsedSec === 'number' && isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
    var pos = totalSec > 0 ? safeElapsed % totalSec : 0;

    var acc = 0;
    for (var i = 0; i < pattern.steps.length; i++) {
      var step = pattern.steps[i];
      if (pos < acc + step.sec || i === pattern.steps.length - 1) {
        var stepElapsed = pos - acc;
        var remaining = Math.ceil(step.sec - stepElapsed);
        if (remaining < 1) remaining = 1;
        if (remaining > step.sec) remaining = step.sec;
        return {
          stepLabel: step.label,
          stepRemainingSec: remaining,
          cycleProgress: totalSec > 0 ? pos / totalSec : 0,
          scale: step.scale
        };
      }
      acc += step.sec;
    }

    var fallback = pattern.steps[0];
    return {
      stepLabel: fallback.label,
      stepRemainingSec: fallback.sec,
      cycleProgress: 0,
      scale: fallback.scale
    };
  }

  /**
   * Create a pure timestamp anchor for the 20-20-20 eye rest mini-timer.
   * @param {number} nowMs
   * @returns {number} startedAtMs
   */
  function createEyeTimer(nowMs) {
    return typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
  }

  /**
   * Derive remaining seconds and completion for the 20-20-20 eye rest timer.
   * Guards against backward clock skew so remaining never exceeds EYE_REST_SEC.
   * @param {number} startedAtMs
   * @param {number} nowMs
   * @returns {{ remainingSec: number, done: boolean }}
   */
  function getEyeTimerRemaining(startedAtMs, nowMs) {
    if (typeof startedAtMs !== 'number' || !isFinite(startedAtMs)) {
      return { remainingSec: EYE_REST_SEC, done: false };
    }
    var safeNow = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : startedAtMs;
    var elapsedMs = Math.max(0, safeNow - startedAtMs);
    var totalMs = EYE_REST_SEC * 1000;
    var remainingMs = Math.max(0, totalMs - elapsedMs);
    return {
      remainingSec: Math.ceil(remainingMs / 1000),
      done: remainingMs <= 0
    };
  }

  function clampHydration(raw) {
    var cups = raw && typeof raw.cups === 'number' && isFinite(raw.cups) ? Math.max(0, Math.floor(raw.cups)) : 0;
    var target = raw && typeof raw.target === 'number' && isFinite(raw.target) && raw.target >= 1
      ? Math.floor(raw.target)
      : DEFAULT_HYDRATION_TARGET;
    return { cups: cups, target: target };
  }

  function prefersReducedMotion() {
    try {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
    } catch (_err) {
      return false;
    }
  }

  function mount(containerEl, opts) {
    if (!containerEl) return null;

    var options = opts && typeof opts === 'object' ? opts : {};
    var getHydration = typeof options.getHydration === 'function' ? options.getHydration : null;
    var onHydrationChange = typeof options.onHydrationChange === 'function' ? options.onHydrationChange : null;
    var onWellnessLog = typeof options.onWellnessLog === 'function' ? options.onWellnessLog : null;
    var onEyeStart = typeof options.onEyeStart === 'function' ? options.onEyeStart : null;
    var onEyeComplete = typeof options.onEyeComplete === 'function' ? options.onEyeComplete : null;

    var destroyed = false;
    var isBreakActive = false;
    var lastBreakIndex = null;
    var promptIndex = 0;

    // Fallback hydration state when caller omits getHydration
    var localHydration = { cups: 0, target: DEFAULT_HYDRATION_TARGET };

    // Eye rest mini-timer state (pure timestamp-derived)
    var eyeStartedAtMs = null;
    var eyeDone = false;
    var eyeIntervalId = null;

    // Breathing pacer state (pure timestamp-derived)
    var breathPatternId = 'box';
    var breathRunning = false;
    var breathStartedAtMs = null;
    var breathIntervalId = null;
    var lastBreathStepKey = '';
    var breathCycleLogged = false;
    var stretchDemoOpen = false;

    containerEl.innerHTML = [
      '<section class="card gb-panel" data-break-active="false" aria-label="Guided break recovery">',
      '  <div class="gb-header">',
      '    <h2 class="gb-title">Guided Break</h2>',
      '    <span class="gb-badge" data-gb-status>Available anytime</span>',
      '  </div>',
      '  <div class="gb-grid">',
      '    <article class="card gb-card" data-gb-widget="eye">',
      '      <div class="gb-card-head">',
      '        <h3 class="gb-card-title">20-20-20 Eye Rest</h3>',
      '        <span class="gb-pill" data-eye-time>20s</span>',
      '      </div>',
      '      <p class="gb-cue" data-eye-cue>Look 20 ft away for 20s</p>',
      '      <div class="gb-progress" role="progressbar" aria-label="Eye rest progress" aria-valuemin="0" aria-valuemax="' + EYE_REST_SEC + '" aria-valuenow="0" data-eye-progressbar>',
      '        <div class="gb-progress-fill" data-eye-fill style="width: 0%;"></div>',
      '      </div>',
      '      <div class="gb-actions">',
      '        <button type="button" class="btn btn-primary" data-eye-start>Start 20s</button>',
      '        <button type="button" class="btn btn-ghost" data-eye-reset>Reset</button>',
      '      </div>',
      '    </article>',
      '    <article class="card gb-card" data-gb-widget="stretch">',
      '      <div class="gb-card-head">',
      '        <h3 class="gb-card-title">Stretch &amp; Posture</h3>',
      '        <span class="gb-pill" data-stretch-duration></span>',
      '      </div>',
      '      <div class="gb-stretch-title" data-stretch-title></div>',
      '      <p class="gb-cue" data-stretch-instruction></p>',
      '      <div class="exercise-demo-wrap" data-stretch-demo hidden>',
      '        <div class="exercise-sprite-stage" aria-hidden="true">',
      '          <div class="exercise-sprite-wrap">',
      '            <img class="exercise-sprite-img" data-stretch-sprite alt="" loading="lazy" />',
      '          </div>',
      '        </div>',
      '        <span class="exercise-demo-caption">Follow the 4-step loop</span>',
      '      </div>',
      '      <div class="gb-actions">',
      '        <button type="button" class="btn btn-secondary" data-stretch-demo-toggle aria-expanded="false">Show guide</button>',
      '        <button type="button" class="btn btn-secondary" data-stretch-next>Next</button>',
      '        <button type="button" class="btn btn-ghost" data-stretch-shuffle>Shuffle</button>',
      '      </div>',
      '    </article>',
      '    <article class="card gb-card" data-gb-widget="hydration">',
      '      <div class="gb-card-head">',
      '        <h3 class="gb-card-title">Hydration</h3>',
      '        <span class="gb-pill" data-hydration-count>0 / ' + DEFAULT_HYDRATION_TARGET + '</span>',
      '      </div>',
      '      <div class="gb-cups" role="img" aria-label="0 of ' + DEFAULT_HYDRATION_TARGET + ' cups" data-hydration-bars></div>',
      '      <div class="gb-actions">',
      '        <button type="button" class="btn btn-secondary" data-hydration-dec aria-label="Remove one cup of water"><svg class="svg-icon" viewBox="0 0 24 24" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>',
      '        <button type="button" class="btn btn-primary" data-hydration-inc aria-label="Add one cup of water"><svg class="svg-icon" viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>',
      '      </div>',
      '    </article>',
      '    <article class="card gb-card" data-gb-widget="breath">',
      '      <div class="gb-card-head">',
      '        <h3 class="gb-card-title">Breathing Pacer</h3>',
      '        <div class="gb-toggle-group" role="group" aria-label="Breathing pattern">',
      '          <button type="button" class="btn btn-ghost gb-pattern-btn" data-breath-pattern="box" aria-pressed="true">Box 4-4-4-4</button>',
      '          <button type="button" class="btn btn-ghost gb-pattern-btn" data-breath-pattern="calm" aria-pressed="false">4-7-8</button>',
      '        </div>',
      '      </div>',
      '      <div class="gb-orb-stage">',
      '        <div class="gb-orb" data-breath-orb aria-hidden="true">',
      '          <svg class="gb-orb-svg" viewBox="0 0 120 120">',
      '            <circle class="gb-orb-ring" cx="60" cy="60" r="46"></circle>',
      '            <circle class="gb-orb-core" cx="60" cy="60" r="30"></circle>',
      '          </svg>',
      '        </div>',
      '        <div class="gb-orb-text">',
      '          <div class="gb-breath-label" data-breath-label aria-live="polite">Ready</div>',
      '          <div class="gb-breath-count" data-breath-count>Box 4-4-4-4</div>',
      '        </div>',
      '      </div>',
      '      <div class="gb-actions">',
      '        <button type="button" class="btn btn-primary" data-breath-toggle>Start</button>',
      '      </div>',
      '    </article>',
      '  </div>',
      '</section>'
    ].join('\n');

    var panelEl = containerEl.querySelector('.gb-panel');
    var statusBadgeEl = containerEl.querySelector('[data-gb-status]');

    // Eye rest elements
    var eyeTimeEl = containerEl.querySelector('[data-eye-time]');
    var eyeCueEl = containerEl.querySelector('[data-eye-cue]');
    var eyeProgressbarEl = containerEl.querySelector('[data-eye-progressbar]');
    var eyeFillEl = containerEl.querySelector('[data-eye-fill]');
    var eyeStartBtn = containerEl.querySelector('[data-eye-start]');
    var eyeResetBtn = containerEl.querySelector('[data-eye-reset]');

    // Stretch elements
    var stretchDurationEl = containerEl.querySelector('[data-stretch-duration]');
    var stretchTitleEl = containerEl.querySelector('[data-stretch-title]');
    var stretchInstructionEl = containerEl.querySelector('[data-stretch-instruction]');
    var stretchDemoWrapEl = containerEl.querySelector('[data-stretch-demo]');
    var stretchSpriteEl = containerEl.querySelector('[data-stretch-sprite]');
    var stretchDemoToggleBtn = containerEl.querySelector('[data-stretch-demo-toggle]');
    var stretchNextBtn = containerEl.querySelector('[data-stretch-next]');
    var stretchShuffleBtn = containerEl.querySelector('[data-stretch-shuffle]');

    // Hydration elements
    var hydrationCountEl = containerEl.querySelector('[data-hydration-count]');
    var hydrationBarsEl = containerEl.querySelector('[data-hydration-bars]');
    var hydrationDecBtn = containerEl.querySelector('[data-hydration-dec]');
    var hydrationIncBtn = containerEl.querySelector('[data-hydration-inc]');

    // Breathing elements
    var breathPatternBtns = containerEl.querySelectorAll('[data-breath-pattern]');
    var breathOrbEl = containerEl.querySelector('[data-breath-orb]');
    var breathLabelEl = containerEl.querySelector('[data-breath-label]');
    var breathCountEl = containerEl.querySelector('[data-breath-count]');
    var breathToggleBtn = containerEl.querySelector('[data-breath-toggle]');

    function stopEyeInterval() {
      if (eyeIntervalId !== null) {
        clearInterval(eyeIntervalId);
        eyeIntervalId = null;
      }
    }

    function stopBreathInterval() {
      if (breathIntervalId !== null) {
        clearInterval(breathIntervalId);
        breathIntervalId = null;
      }
    }

    function renderEyeTimer(nowMs) {
      var remainingSec = EYE_REST_SEC;
      var done = false;
      var wasRunning = eyeStartedAtMs !== null;

      if (wasRunning) {
        var state = getEyeTimerRemaining(eyeStartedAtMs, nowMs);
        remainingSec = state.remainingSec;
        done = state.done;
      } else if (eyeDone) {
        remainingSec = 0;
        done = true;
      }

      var elapsedSec = EYE_REST_SEC - remainingSec;
      var pct = Math.max(0, Math.min(100, (elapsedSec / EYE_REST_SEC) * 100));

      if (eyeTimeEl) eyeTimeEl.textContent = remainingSec + 's';
      if (eyeFillEl) eyeFillEl.style.width = pct.toFixed(1) + '%';
      if (eyeProgressbarEl) eyeProgressbarEl.setAttribute('aria-valuenow', String(elapsedSec));

      if (done) {
        var justCompleted = wasRunning && !eyeDone;
        eyeDone = true;
        eyeStartedAtMs = null;
        stopEyeInterval();
        if (eyeCueEl) eyeCueEl.textContent = 'Eyes rested';
        if (eyeStartBtn) {
          eyeStartBtn.textContent = 'Restart 20s';
          eyeStartBtn.disabled = false;
        }
        panelEl.setAttribute('data-eye-done', 'true');
        if (justCompleted) {
          if (onWellnessLog) {
            onWellnessLog({ kind: 'eye_rest', response: 'done', detail: '20-20-20' });
          }
          if (onEyeComplete) {
            onEyeComplete();
          }
        }
      } else {
        panelEl.setAttribute('data-eye-done', 'false');
        if (eyeCueEl) eyeCueEl.textContent = 'Look 20 ft away for 20s';
        if (eyeStartBtn) {
          eyeStartBtn.textContent = eyeStartedAtMs !== null ? 'Resting…' : 'Start 20s';
          eyeStartBtn.disabled = eyeStartedAtMs !== null;
        }
      }
    }

    function startEyeTimer() {
      if (destroyed) return;
      if (onEyeStart) onEyeStart();
      stopEyeInterval();
      eyeDone = false;
      var now = Date.now();
      eyeStartedAtMs = createEyeTimer(now);
      renderEyeTimer(now);
      eyeIntervalId = setInterval(function () {
        if (destroyed) {
          stopEyeInterval();
          return;
        }
        renderEyeTimer(Date.now());
      }, 200);
    }

    function resetEyeTimer() {
      if (destroyed) return;
      stopEyeInterval();
      eyeStartedAtMs = null;
      eyeDone = false;
      renderEyeTimer(Date.now());
    }

    function syncStretchDemo() {
      var prompt = STRETCH_PROMPTS[promptIndex % STRETCH_PROMPTS.length];
      var canShow = Boolean(prompt && prompt.sprite);
      if (stretchDemoToggleBtn) {
        stretchDemoToggleBtn.hidden = !canShow;
        stretchDemoToggleBtn.setAttribute('aria-expanded', stretchDemoOpen && canShow ? 'true' : 'false');
        stretchDemoToggleBtn.textContent = stretchDemoOpen && canShow ? 'Hide guide' : 'Show guide';
      }
      if (stretchDemoWrapEl) {
        stretchDemoWrapEl.hidden = !(stretchDemoOpen && canShow);
      }
      if (stretchSpriteEl) {
        if (stretchDemoOpen && canShow) {
          if (stretchSpriteEl.getAttribute('src') !== prompt.sprite) {
            stretchSpriteEl.setAttribute('src', prompt.sprite);
          }
          stretchSpriteEl.setAttribute('alt', prompt.title + ' step-by-step animation');
        } else {
          if (stretchSpriteEl.removeAttribute) stretchSpriteEl.removeAttribute('src');
          stretchSpriteEl.setAttribute('alt', '');
        }
      }
    }

    function renderStretchPrompt() {
      var prompt = STRETCH_PROMPTS[promptIndex % STRETCH_PROMPTS.length];
      if (!prompt) return;
      if (stretchTitleEl) stretchTitleEl.textContent = prompt.title;
      if (stretchInstructionEl) stretchInstructionEl.textContent = prompt.instruction;
      if (stretchDurationEl) stretchDurationEl.textContent = prompt.duration;
      syncStretchDemo();
    }

    function toggleStretchDemo() {
      if (destroyed) return;
      stretchDemoOpen = !stretchDemoOpen;
      syncStretchDemo();
    }

    function nextStretchPrompt() {
      if (destroyed) return;
      promptIndex = (promptIndex + 1) % STRETCH_PROMPTS.length;
      renderStretchPrompt();
    }

    function shuffleStretchPrompt() {
      if (destroyed || STRETCH_PROMPTS.length <= 1) return;
      var nextIdx = promptIndex;
      while (nextIdx === promptIndex) {
        nextIdx = Math.floor(Math.random() * STRETCH_PROMPTS.length);
      }
      promptIndex = nextIdx;
      renderStretchPrompt();
    }

    function readHydration() {
      if (getHydration) {
        return clampHydration(getHydration());
      }
      return clampHydration(localHydration);
    }

    function syncHydration() {
      if (destroyed) return;
      var h = readHydration();
      if (hydrationCountEl) {
        hydrationCountEl.textContent = h.cups + ' / ' + h.target;
      }
      if (hydrationDecBtn) {
        hydrationDecBtn.disabled = h.cups <= 0;
      }
      if (hydrationBarsEl) {
        hydrationBarsEl.setAttribute('aria-label', h.cups + ' of ' + h.target + ' cups');
        var existing = hydrationBarsEl.children.length;
        if (existing !== h.target) {
          hydrationBarsEl.innerHTML = '';
          for (var i = 0; i < h.target; i++) {
            var seg = document.createElement('span');
            seg.className = 'gb-cup';
            hydrationBarsEl.appendChild(seg);
          }
        }
        for (var j = 0; j < h.target; j++) {
          var el = hydrationBarsEl.children[j];
          if (j < h.cups) {
            el.classList.add('is-filled');
          } else {
            el.classList.remove('is-filled');
          }
        }
      }
    }

    function adjustHydration(delta) {
      if (destroyed) return;
      var current = readHydration();
      var nextCups = Math.max(0, current.cups + delta);
      if (nextCups === current.cups && delta < 0) return;

      localHydration = { cups: nextCups, target: current.target };
      if (onHydrationChange) {
        onHydrationChange(nextCups);
      }
      syncHydration();
    }

    function renderBreathPatternButtons() {
      for (var i = 0; i < breathPatternBtns.length; i++) {
        var btn = breathPatternBtns[i];
        var isSelected = btn.getAttribute('data-breath-pattern') === breathPatternId;
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        if (isSelected) {
          btn.classList.add('is-active');
        } else {
          btn.classList.remove('is-active');
        }
      }
    }

    function renderBreathFrame(nowMs) {
      var pattern = resolvePattern(breathPatternId);
      if (!breathRunning || breathStartedAtMs === null) {
        lastBreathStepKey = '';
        if (breathLabelEl && breathLabelEl.textContent !== 'Ready') breathLabelEl.textContent = 'Ready';
        if (breathCountEl) breathCountEl.textContent = pattern.label;
        if (breathToggleBtn) breathToggleBtn.textContent = 'Start';
        if (breathOrbEl) {
          breathOrbEl.setAttribute('data-breathing', 'false');
          breathOrbEl.style.transitionDuration = '0.25s';
          breathOrbEl.style.transform = prefersReducedMotion() ? '' : 'scale(1)';
        }
        return;
      }

      var elapsedSec = Math.max(0, (nowMs - breathStartedAtMs) / 1000);
      var state = getBreathState(breathPatternId, elapsedSec);

      if (breathLabelEl && breathLabelEl.textContent !== state.stepLabel) {
        breathLabelEl.textContent = state.stepLabel;
      }
      if (breathCountEl) breathCountEl.textContent = state.stepRemainingSec + 's';
      if (breathToggleBtn) breathToggleBtn.textContent = 'Stop';

      if (!breathCycleLogged && onWellnessLog) {
        var patternTotalSec = getPatternDurationSec(pattern);
        if (patternTotalSec > 0 && elapsedSec >= patternTotalSec) {
          breathCycleLogged = true;
          onWellnessLog({ kind: 'breathing', response: 'done', detail: pattern.label });
        }
      }

      if (breathOrbEl) {
        breathOrbEl.setAttribute('data-breathing', 'true');
        if (prefersReducedMotion()) {
          breathOrbEl.style.transitionDuration = '0s';
          breathOrbEl.style.transform = '';
        } else {
          var stepKey = breathPatternId + '|' + state.stepLabel + '|' + state.scale;
          if (stepKey !== lastBreathStepKey) {
            lastBreathStepKey = stepKey;
            var total = getPatternDurationSec(pattern);
            var pos = total > 0 ? elapsedSec % total : 0;
            var acc = 0;
            var stepSec = 4;
            for (var i = 0; i < pattern.steps.length; i++) {
              if (pos < acc + pattern.steps[i].sec || i === pattern.steps.length - 1) {
                stepSec = pattern.steps[i].sec;
                break;
              }
              acc += pattern.steps[i].sec;
            }
            breathOrbEl.style.transitionDuration = stepSec + 's';
            breathOrbEl.style.transform = 'scale(' + state.scale + ')';
          }
        }
      }
    }

    function stopBreathing() {
      stopBreathInterval();
      breathRunning = false;
      breathStartedAtMs = null;
      renderBreathFrame(Date.now());
    }

    function startBreathing() {
      if (destroyed) return;
      stopBreathInterval();
      breathRunning = true;
      breathCycleLogged = false;
      breathStartedAtMs = Date.now();
      lastBreathStepKey = '';
      renderBreathFrame(breathStartedAtMs);
      breathIntervalId = setInterval(function () {
        if (destroyed) {
          stopBreathInterval();
          return;
        }
        renderBreathFrame(Date.now());
      }, 200);
    }

    function toggleBreathing() {
      if (breathRunning) {
        stopBreathing();
      } else {
        startBreathing();
      }
    }

    function handlePatternClick(evt) {
      if (destroyed) return;
      var target = evt.currentTarget;
      var nextId = target.getAttribute('data-breath-pattern');
      if (!nextId || !Object.prototype.hasOwnProperty.call(BREATH_PATTERNS, nextId)) return;
      if (nextId === breathPatternId) return;
      breathPatternId = nextId;
      renderBreathPatternButtons();
      if (breathRunning) {
        startBreathing();
      } else {
        renderBreathFrame(Date.now());
      }
    }

    function onEyeStartClick() { startEyeTimer(); }
    function onEyeResetClick() { resetEyeTimer(); }
    function onStretchDemoToggleClick() { toggleStretchDemo(); }
    function onStretchNextClick() { nextStretchPrompt(); }
    function onStretchShuffleClick() { shuffleStretchPrompt(); }
    function onHydrationDecClick() { adjustHydration(-1); }
    function onHydrationIncClick() { adjustHydration(1); }
    function onBreathToggleClick() { toggleBreathing(); }

    if (eyeStartBtn) eyeStartBtn.addEventListener('click', onEyeStartClick);
    if (eyeResetBtn) eyeResetBtn.addEventListener('click', onEyeResetClick);
    if (stretchDemoToggleBtn) stretchDemoToggleBtn.addEventListener('click', onStretchDemoToggleClick);
    if (stretchNextBtn) stretchNextBtn.addEventListener('click', onStretchNextClick);
    if (stretchShuffleBtn) stretchShuffleBtn.addEventListener('click', onStretchShuffleClick);
    if (hydrationDecBtn) hydrationDecBtn.addEventListener('click', onHydrationDecClick);
    if (hydrationIncBtn) hydrationIncBtn.addEventListener('click', onHydrationIncClick);
    if (breathToggleBtn) breathToggleBtn.addEventListener('click', onBreathToggleClick);
    for (var b = 0; b < breathPatternBtns.length; b++) {
      breathPatternBtns[b].addEventListener('click', handlePatternClick);
    }

    function setBreakActive(isBreak, breakIndex) {
      if (destroyed) return;
      var wasActive = isBreakActive;
      var nextActive = Boolean(isBreak);
      isBreakActive = nextActive;
      panelEl.setAttribute('data-break-active', isBreakActive ? 'true' : 'false');
      if (statusBadgeEl) {
        statusBadgeEl.textContent = isBreakActive ? 'Break active' : 'Available anytime';
      }

      if (wasActive && !isBreakActive && stretchDemoOpen) {
        stretchDemoOpen = false;
        syncStretchDemo();
      }

      if (isBreakActive && typeof breakIndex === 'number' && isFinite(breakIndex)) {
        var normalized = Math.floor(breakIndex);
        if (normalized !== lastBreakIndex) {
          lastBreakIndex = normalized;
          var len = STRETCH_PROMPTS.length;
          promptIndex = ((normalized % len) + len) % len;
          renderStretchPrompt();
        }
      }
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      stopEyeInterval();
      stopBreathInterval();

      if (eyeStartBtn) eyeStartBtn.removeEventListener('click', onEyeStartClick);
      if (eyeResetBtn) eyeResetBtn.removeEventListener('click', onEyeResetClick);
      if (stretchDemoToggleBtn) stretchDemoToggleBtn.removeEventListener('click', onStretchDemoToggleClick);
      if (stretchNextBtn) stretchNextBtn.removeEventListener('click', onStretchNextClick);
      if (stretchShuffleBtn) stretchShuffleBtn.removeEventListener('click', onStretchShuffleClick);
      if (hydrationDecBtn) hydrationDecBtn.removeEventListener('click', onHydrationDecClick);
      if (hydrationIncBtn) hydrationIncBtn.removeEventListener('click', onHydrationIncClick);
      if (breathToggleBtn) breathToggleBtn.removeEventListener('click', onBreathToggleClick);
      for (var i = 0; i < breathPatternBtns.length; i++) {
        breathPatternBtns[i].removeEventListener('click', handlePatternClick);
      }
      containerEl.innerHTML = '';
    }

    // Initial render
    renderEyeTimer(Date.now());
    renderStretchPrompt();
    syncHydration();
    renderBreathPatternButtons();
    renderBreathFrame(Date.now());

    return {
      setBreakActive: setBreakActive,
      syncHydration: syncHydration,
      destroy: destroy
    };
  }

  var api = {
    EYE_REST_SEC: EYE_REST_SEC,
    STRETCH_PROMPTS: STRETCH_PROMPTS,
    BREATH_PATTERNS: BREATH_PATTERNS,
    getBreathState: getBreathState,
    createEyeTimer: createEyeTimer,
    getEyeTimerRemaining: getEyeTimerRemaining,
    mount: mount
  };

  root.PomodoIt = root.PomodoIt || {};
  root.PomodoIt.GuidedBreak = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
