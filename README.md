# Micro

Micro is a personal launcher for tiny web apps ("applets") that runs as an
iPhone **Home Screen Web App**. It is published with GitHub Pages at:

**https://andrewbayly.github.io/micro/**

The launcher is added to the home screen once. After that, a new applet is
just a folder pushed to this repo plus one line in `apps.json`. There is no
install step per applet.

## How it works

- `index.html` is the launcher. It reads `apps.json` and shows a grid of
  icons. Tapping an icon is a plain link: the applet page replaces the
  launcher and runs full-screen in the same home-screen window.
- `home.js` is a shared script every applet loads. A **two-finger tap**
  anywhere in an applet goes back to the launcher (Escape does the same on
  desktop). It also shows a brief "Two-finger tap to go home" hint the first
  time an applet opens in a session.
- The launcher reloads `apps.json` (with a cache-busting `?t=` query) when it
  opens, when you return from an applet, and when Micro comes back to the
  foreground. New applets appear about a minute after a push.
- `sw.js` is a service worker (registered by the launcher and by `home.js`).
  It is **network first**: every file under `/micro/` is fetched fresh from
  GitHub, skipping the phone's HTTP cache, so a push shows up as soon as
  GitHub Pages publishes it. Each fresh copy is saved and used when there's
  no signal (or after 4 s of waiting). Each launcher visit also saves every
  applet in `apps.json` for offline use (at most every 10 minutes).
- There is no build step. Everything is plain static files served as-is from
  the `main` branch.

```
micro/
├── index.html            launcher
├── apps.json             list of applets shown in the launcher
├── home.js               shared two-finger-tap-to-go-home script
├── sw.js                 service worker: fresh files online, saved copies offline
├── apple-touch-icon.png  launcher's home-screen icon
└── <applet>/             one folder per applet
    ├── index.html
    ├── apple-touch-icon.png   180×180 icon, shown in the launcher
    └── (any other .js/.css/assets the applet needs)
```

## Building a new applet: checklist

When asked to "build a Micro applet", do all of the following:

1. **Pick a folder name**: short, lowercase, no spaces (e.g. `tilt-maze`).
   The applet will live at `https://andrewbayly.github.io/micro/<name>/`.
2. **Create `<name>/index.html`** from the template below. Keep everything
   self-contained in the folder. Use relative paths only, and avoid external
   libraries or CDNs unless they are really needed (the phone may have poor
   signal).
3. **Load `home.js`** with `<script src="../home.js"></script>` as the last
   tag before `</body>`. Without it there is no way back to the launcher.
4. **Make a 180×180 `apple-touch-icon.png`** in the folder: a simple, bold
   icon on a dark background. Python and Pillow work fine for this.
5. **Add the applet to `apps.json`**: `{ "name": "Tilt Maze", "path": "tilt-maze/" }`.
   The path needs a trailing slash. Order in the file is the order in the
   launcher.
6. **Test locally** before pushing. Serve the repo root with
   `python3 -m http.server` (`fetch` of `apps.json` needs http, not
   `file://`). Check it at a phone-sized viewport (about 390×844) with touch
   enabled, and look for console errors.
7. **Commit to `main` and push.** GitHub Pages deploys `main` / root
   automatically. Fetch first and rebase if the remote has moved, because
   Andrew also pushes from other places.

## Applet rules

These come from things that actually went wrong on the iPhone.

- **Full-screen, no browser behaviour.** No scrolling, rubber-banding, pinch
  zoom, text selection or long-press callouts. Use the template's CSS and
  `touchmove` `preventDefault`.
- **Respect the safe areas.** The status bar is translucent
  (`black-translucent`), so the page extends under the status bar and the
  home indicator. Keep interactive content and physics boundaries inside
  `env(safe-area-inset-*)`. For a canvas, read the insets from a hidden
  probe element (see the template) and use them as the play-area bounds.
- **Measure the screen defensively.** In home-screen mode iOS can report a
  viewport taller than what's visible, so take the *smallest* of
  `innerWidth/innerHeight`, `document.documentElement.clientHeight` and
  `visualViewport` (the template's `screenBox()` does this).
- **Size a canvas from the window, never from the canvas itself.** After a
  rotation iOS can still report the canvas at its old size, so measuring it
  gives a stretched, wrong drawing in landscape. Set the canvas's CSS size
  (`canvas.style.width/height` in px) and its buffer (`canvas.width/height`
  times `devicePixelRatio`) from the window measurement so they always agree.
- **Handle rotation.** Listen for `resize`, `orientationchange` and
  `visualViewport` resize, and measure again at about 100, 300 and 700 ms
  afterwards, because iOS settles on the new size late. `tiles/tiles.js` has
  a working `resize()` / `resizeSoon()` pair.
- **Don't use two-finger taps** inside an applet. That gesture belongs to
  `home.js`. Pinches and two-finger drags are fine. A quick two-finger tap
  is the only thing that goes home.
- **Tilt / motion needs a tap first.** On iOS,
  `DeviceOrientationEvent.requestPermission()` must be called from a user
  gesture, so show a "Tap to start" overlay and request it there. Prefer
  `deviceorientation` (beta/gamma) over `devicemotion`, because its signs
  are consistent across iOS and Android, and rotate by `screen.orientation.angle`
  for landscape. The `blobs` applet has a working implementation.
- **Prefix storage keys.** All applets share one origin, so `localStorage`
  is shared. Use keys like `<name>.highscore`.
- **Expect to be restarted.** Leaving an applet unloads it, and iOS may
  relaunch Micro at the launcher. Save anything worth keeping.
- **Work offline.** The service worker saves an applet's `index.html` plus
  every same-folder file it names in a `src="..."` or `href="..."`
  attribute. Files loaded any other way (from JavaScript) are saved the
  first time they're used online. Cache keys ignore query strings, so don't
  use `?` to tell two different files apart.
- **Only original code.** Don't copy someone else's code into this public
  repo unless its license allows it. If the user asks to "port" something
  with no license, write an original version in the same spirit and say so.
- **Big, thumb-friendly UI.** Size text and controls in `vw`/`vmin` or
  generous px. It is used on a phone, often in a moving car.

## Applet template

```html
<!DOCTYPE html><html lang="en"><head>
    <meta charset="utf-8">
    <title>APPLET NAME</title>
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="APPLET NAME" />
    <meta name="viewport" content="user-scalable=no, width=device-width, initial-scale=1, viewport-fit=cover" />
    <link rel="apple-touch-icon" href="./apple-touch-icon.png" />
    <style>
      html, body {
        margin: 0; height: 100%;
        background: #111418; color: #fff;
        overflow: hidden; touch-action: none;
        -webkit-user-select: none; user-select: none;
        -webkit-touch-callout: none;
        -webkit-tap-highlight-color: transparent;
        font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      }
      /* Content area that stays clear of the status bar and home indicator. */
      .safe {
        position: fixed; inset: 0; box-sizing: border-box;
        padding: env(safe-area-inset-top) env(safe-area-inset-right)
                 env(safe-area-inset-bottom) env(safe-area-inset-left);
      }
      /* For canvas applets: full-screen canvas plus an invisible probe
         whose padding gives the safe-area insets to JavaScript. */
      canvas { display: block; position: fixed; inset: 0; width: 100%; height: 100%; }
      #safe-probe {
        position: fixed; inset: 0; visibility: hidden; pointer-events: none;
        padding: env(safe-area-inset-top) env(safe-area-inset-right)
                 env(safe-area-inset-bottom) env(safe-area-inset-left);
      }
    </style>
  </head>
  <body>
    <div class="safe">
      <!-- applet content -->
    </div>
    <div id="safe-probe"></div>

    <script>
      document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

      // Usable screen size and safe-area insets (in CSS px).
      function screenBox() {
        const vv = window.visualViewport;
        const w = Math.min(window.innerWidth, vv ? vv.width : Infinity);
        const h = Math.min(window.innerHeight,
                           document.documentElement.clientHeight || Infinity,
                           vv ? vv.height : Infinity);
        const cs = getComputedStyle(document.getElementById('safe-probe'));
        return {
          width: w, height: h,
          top: parseFloat(cs.paddingTop) || 0,
          right: parseFloat(cs.paddingRight) || 0,
          bottom: parseFloat(cs.paddingBottom) || 0,
          left: parseFloat(cs.paddingLeft) || 0,
        };
      }
    </script>
    <script src="../home.js"></script>
  </body>
</html>
```

## Existing applets

| Folder   | What it is |
|----------|------------|
| `tiles/` | Andrew's aperiodic pair of convex polygons (a pentagon and a heptagon, from Tile(299,240)), drawn lazily from the hat substitution system so it can be dragged millions of tiles in any direction. Pinch to zoom, tap to show parent tiles. Uses hatviz (BSD, Craig S. Kaplan) in `tiles/hatviz.js`. |
| `blobs/` | Soft-body blobs with faces. Tilt to pour them around, drag to fling, tap empty space to add one, double-tap to pop. A good reference for canvas, physics, tilt, safe areas and touch. |
| `tilt-maze/` | Tilt to roll a ball through a generated maze into the gold hole. Levels get bigger; from level 4, trap holes send you back to the start. Best times saved per level. |
| `hello/` | Hello world. Tap to change colours. The minimal example. |

## One-time setup (already done)

- GitHub Pages: **Settings → Pages → Deploy from a branch → `main` / root**.
- On the iPhone: open the launcher URL in Safari, then
  **≡ → Share → Add to Home Screen**.
