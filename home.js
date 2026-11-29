// home.js: shared helper for micro applets.
// Add <script src="../home.js"></script> to an applet page, and a
// two-finger tap anywhere takes you back to the launcher.

(function () {
  const script = document.currentScript;
  const launcherUrl = new URL('./', script ? script.src : location.href).href;

  function goHome() {
    location.href = launcherUrl;
  }

  // Two-finger tap: two fingers down together, lifted quickly, barely moved.
  let start = null;

  document.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      start = {
        t: Date.now(),
        pts: Array.from(e.touches, t => ({ id: t.identifier, x: t.clientX, y: t.clientY })),
        moved: false,
      };
    } else if (e.touches.length > 2) {
      start = null;
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', e => {
    if (!start) return;
    for (const t of e.touches) {
      const p = start.pts.find(q => q.id === t.identifier);
      if (p && Math.hypot(t.clientX - p.x, t.clientY - p.y) > 20) start.moved = true;
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchend', e => {
    if (!start) return;
    if (e.touches.length === 0) {
      const quick = Date.now() - start.t < 400;
      const tap = quick && !start.moved;
      start = null;
      if (tap) goHome();
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchcancel', () => { start = null; }, { capture: true, passive: true });

  // Desktop fallback: Escape goes home.
  document.addEventListener('keydown', e => { if (e.key === 'Escape') goHome(); });

  // A short reminder the first time an applet opens in each session.
  try {
    const key = 'micro-hint-shown';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      const hint = document.createElement('div');
      hint.textContent = 'Two-finger tap to go home';
      hint.style.cssText = [
        'position:fixed', 'left:50%', 'transform:translateX(-50%)',
        'bottom:calc(env(safe-area-inset-bottom) + 24px)',
        'padding:10px 18px', 'border-radius:99px',
        'background:rgba(255,255,255,0.16)', 'color:#fff',
        'font:500 15px -apple-system,BlinkMacSystemFont,sans-serif',
        '-webkit-backdrop-filter:blur(10px)', 'backdrop-filter:blur(10px)',
        'pointer-events:none', 'z-index:2147483647',
        'transition:opacity 0.6s', 'opacity:1',
      ].join(';');
      const show = () => {
        document.body.appendChild(hint);
        setTimeout(() => { hint.style.opacity = '0'; }, 2500);
        setTimeout(() => hint.remove(), 3200);
      };
      if (document.body) show(); else addEventListener('DOMContentLoaded', show);
    }
  } catch (err) { /* storage unavailable: skip the hint */ }

  // Micro's service worker: newest files when online, saved copies offline.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(launcherUrl + 'sw.js', { scope: launcherUrl }).catch(() => {});
  }

  window.microHome = goHome;
})();
