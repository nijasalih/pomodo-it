# Pomodo It — Install & Usage Guide

**Pomodo It** is a zero-build, offline-first AMOLED Pomodoro Progressive Web App (PWA) designed for Android Chrome. No Node.js, npm, Android SDK, or backend server is required.

---

## Option 1 (Recommended): Free HTTPS Install on Android

Android Chrome requires HTTPS (or `localhost`) to enable **Install app**, offline Service Worker caching, and Web Notification action buttons.

- **Netlify Drop (fastest, no Git needed):** Visit `app.netlify.com/drop` and drag the `pomodo-it/` folder onto the page. Open the generated `https://...` URL on Android Chrome → menu (`⋮`) → **Install app**.
- **GitHub Pages:** Push `pomodo-it/` to a GitHub repo, enable **Settings → Pages**, and open the published `https://...` URL on Android Chrome → **Install app**.
- **Cloudflare Pages:** Upload the `pomodo-it/` folder as a static site (no build command).

After the first load, **Pomodo It** caches its full app shell via `sw.js` and works 100% offline.

---

## Option 2: Open Locally (`index.html`)

You can open `index.html` directly on your device without hosting it.

- **Works offline with zero hosting:** timer, Flowtime, overtime, Break Debt, presets, Web Audio chimes, Vibration, ambient noise, guided breaks, tasks, Strict Mode, themes, and localStorage analytics.
- **Android Chrome `file://` caveat:** Chrome disables standalone **Install app** icons and Service Worker Notification action buttons on `file://` URLs. The app shows a dismissible banner when opened this way.

---

## Option 3: Local USB Install (No Cloud Hosting)

If you have `adb` and any local static file server on your computer:

1. Serve the `pomodo-it/` folder on `http://localhost:8080`.
2. Forward the port over USB: `adb reverse tcp:8080 tcp:8080`.
3. Open `http://localhost:8080` in Android Chrome → **Install app**.

---

## Android Chrome Background & Audio Notes

- **Drift-free timing:** Remaining, elapsed, and overtime durations are derived from wall-clock timestamps (`Date.now()`) and catch up immediately on `visibilitychange`, `pageshow`, and `focus`.
- **Doze & background audio limit:** Unlike native Android `AlarmManager`, a PWA cannot guarantee waking a frozen/Doze background tab to play sound. Keep **Wake Lock** enabled during focus sessions when reliable foreground alarms matter.
- **Data storage:** All tasks, settings, hydration count, streaks, and logs stay strictly on-device in `localStorage` (no accounts, sync, or import/export).

---

## Running Unit Tests

- **Browser:** Open `pomodo-it/tests/test-runner.html` to run all 9 zero-dependency test suites.
- **Node.js (optional):**
  ```bash
  node pomodo-it/tests/timer-engine.test.js
  node pomodo-it/tests/alert-audio.test.js
  node pomodo-it/tests/guided-break.test.js
  node pomodo-it/tests/analytics-aggregator.test.js
  node pomodo-it/tests/review-regressions.test.js
  node pomodo-it/tests/focus-bar-layout.test.js
  node pomodo-it/tests/ui-revamp-standards.test.js
  node pomodo-it/tests/prompt-engine.test.js
  node pomodo-it/tests/app-pages.test.js
  ```
