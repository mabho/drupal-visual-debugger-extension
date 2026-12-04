# Drupal Visual Debugger — Chrome Extension

Thin Chrome (Manifest V3) wrapper around
[`drupal-visual-debugger`](https://github.com/mabho/drupal-visual-debugger),
the framework-agnostic engine that renders on-screen overlays and a fly-out
inspector panel from Drupal's Twig theme-debug output. Grab the latest
built release of that library from
[its Releases page](https://github.com/mabho/drupal-visual-debugger/releases).

This extension does not reimplement any debugging logic — it just links to
the library's built assets (see "The `drupal-visual-debugger` dependency"
below) and injects them into a tab when you click the toolbar icon.

## Requirements

The site you're inspecting must have Twig debugging enabled
(`services.yml` -> `twig.config.debug: true`, or the equivalent
`development.services.yml` override). Without it, Drupal doesn't emit the
`THEME DEBUG` HTML comments this library parses, and there's nothing to
overlay.

## How it works

- `background.js` — a service worker. Clicking the toolbar icon toggles the
  debugger on/off for that tab: turning it on requests host permission for
  that tab's specific origin (`chrome.permissions.request`, prompting once
  per origin), then injects, via `chrome.scripting`:
  1. `node_modules/drupal-visual-debugger/dist/visual-debugger.min.css` (overlay styles);
  2. `.../visual-debugger.fonts.css` (the overlay's icon font). This one is
     fetched and its relative `url(fonts/...)` paths rewritten to absolute
     `chrome-extension://` URLs before injection, since `insertCSS` would
     otherwise resolve them against the debugged site and 404;
  3. `.../visual-debugger.global.min.js`, followed by `content/init.js`.

  The on state is tracked per tab (`chrome.storage.session`, keyed by tab
  ID + origin), shown as an "ON" badge on the toolbar icon, and survives
  same-origin navigation — `chrome.tabs.onUpdated` re-injects on every new
  document as long as the tab stays on that origin. Navigating to a
  different origin, or closing the tab, clears the tracked state (no
  auto-reinjection there — you'd click the icon again). Because it's
  session storage, everything starts off again after a browser restart.
  Turning it off calls the library's `destroy()` (see below) to remove
  everything from the live page without a reload.
- `content/init.js` — calls `DrupalVisualDebugger.init()`, passing a small
  storage adapter that bridges the library's synchronous `get`/`set`
  interface to `chrome.storage.local` (values are pre-fetched before
  `init()` runs, then written through on every `set`). The returned instance
  is stashed on `window.__drupalVisualDebuggerInstance` so `background.js`
  can call `.destroy()` on it later.
- `node_modules/drupal-visual-debugger/` — the library's built output,
  installed via npm (see below). Nothing in this repo modifies or
  duplicates those files.

Permissions: `activeTab` + `scripting` (inject into the tab you click),
`storage` (persist the panel's own activation state/width, separately from
the on/off tracking above), and `optional_host_permissions` for `http(s)`
origins — granted per-origin, at the moment you turn the debugger on for
that tab, rather than declared upfront for every site. `web_accessible_resources`
exposes the library's `dist/fonts/` files so the overlay's icon font can
load from the rewritten `chrome-extension://` URLs in the injected fonts
CSS. The inspector panel doesn't need any of this: it renders inside a
Shadow DOM with its own styles and fonts embedded in the JS bundle.

## The `drupal-visual-debugger` dependency

This repo pulls in the library as a plain npm dependency pointed at a
pre-built release tarball — **not** an npm-registry package, and
deliberately not a git dependency either (a git dependency would run the
library's own build on every `npm install`; a tarball URL is treated as
already-built, so nothing compiles here):

```json
"dependencies": {
  "drupal-visual-debugger": "https://github.com/mabho/drupal-visual-debugger/releases/download/1.3.1/drupal-visual-debugger-1.3.1.tgz"
}
```

Run `npm install` to fetch it — this populates
`node_modules/drupal-visual-debugger/dist/` with the compiled JS/CSS and
icon font that `manifest.json`/`background.js` reference directly.
`package-lock.json` records a `sha512` integrity hash for that exact
tarball, computed automatically by npm from the downloaded bytes (nothing
to compute by hand) — a future `npm ci` will fail loudly if that release
asset's contents ever changed unexpectedly.

### Updating to a newer library release

1. Find the release you want on the
   [Releases page](https://github.com/mabho/drupal-visual-debugger/releases)
   and copy its `.tgz` asset URL.
2. Run:
   ```
   npm install https://github.com/mabho/drupal-visual-debugger/releases/download/<version>/drupal-visual-debugger-<version>.tgz
   ```
   npm rewrites both the `dependencies` entry in `package.json` and the
   `integrity` hash in `package-lock.json` for you — there is no separate
   version-pinning or hashing step. Commit both files.
3. Reload the unpacked extension in `chrome://extensions` to pick up the new
   files.

There's no `latest`/semver-range shorthand here (this isn't a registry
package), so bumping the version is always this explicit, one-release-at-a-time
step.

## Loading unpacked (development)

1. Run `npm install` (see above — populates `node_modules/drupal-visual-debugger/`).
2. Visit `chrome://extensions`.
3. Enable "Developer mode".
4. Click "Load unpacked" and select this folder.
5. Navigate to a Drupal page with Twig debugging enabled and click the
   extension's toolbar icon (grant the permission prompt for that site).

### Developing against a local library checkout

To test library changes without cutting a release, keep the library cloned
as a sibling folder (`../drupal-visual-debugger-library`, or set
`VD_LIBRARY_DIR`) and run two watchers:

```bash
# in the library folder
npm run watch

# in this folder
npm run dev            # or: npm run dev -- --once  (single copy, no watching)
```

`npm run dev` copies the library's `dist/` over
`node_modules/drupal-visual-debugger/dist/`, then again after every
rebuild, printing each build's compile time. Then reload the debugged
page: with the debugger toggled on, `background.js` re-injects the library
on every same-origin load, so the page picks up the new build.

To confirm the page runs that build and not the installed release, look
for the yellow `Dev build · v… · compiled <time>` strip at the top of the
panel (and the matching console line). The library's `npm run watch`
stamps it on every rebuild; a release build never shows it. If the sync
output says `NOT a dev build`, the library was built with plain
`npm run build`. You don't need to reload the extension in
`chrome://extensions` for library changes; you do for changes to the
extension's own `background.js` or `manifest.json`.

Files are copied, not symlinked, because an unpacked extension can only
load files from inside its own folder.

The dev copy replaces the installed release until you run
`npm run dev:restore` (an `npm ci`, which reinstalls the version pinned in
`package-lock.json`). `npm run package` refuses to zip a dev build, and CI
builds release zips from a clean `npm ci`.

## Releasing a new version

From an up-to-date `main` with a clean working tree:

```bash
npm version patch   # or minor / major
```

This bumps `package.json`/`package-lock.json`, runs the `version` script
(`scripts/sync-manifest-version.mjs` copies the new version into
`manifest.json`'s `"version"` and stages it), commits, tags, and pushes
(`postversion`). Tags carry npm's default `v` prefix (e.g. `v1.0.4`), unlike
the library's un-prefixed tags.

The tag push triggers [`.github/workflows/release.yml`](.github/workflows/release.yml),
which runs `npm ci` and `npm run package` (below), and attaches the zip
(`drupal-visual-debugger-extension-<tag>.zip`) to a new GitHub Release.
The workflow file must already be on `main` for a tag push to trigger it.

## Packaging for the Chrome Web Store

```bash
npm ci            # reinstall the pinned library (drops any dev sync)
npm run package   # -> release/drupal-visual-debugger-extension-<version>.zip
```

Upload that zip on the Chrome Web Store developer dashboard. It has
`manifest.json` at its root and holds only what the extension loads at
runtime: `manifest.json`, `background.js`, `content/init.js`, the icons,
`LICENSE`, and the library's `visual-debugger.min.css`,
`visual-debugger.fonts.css`, `visual-debugger.global.min.js` and
`dist/fonts/`. Sourcemaps, the library's `src/`, the README and the
privacy policy page stay out. `release/` is gitignored.

[`scripts/package-extension.mjs`](scripts/package-extension.mjs) refuses
to package, with a message saying what to fix, when:

- `node_modules` holds a dev build of the library (from `npm run dev`);
- the installed library version differs from the one `package-lock.json`
  pins;
- `manifest.json`'s version differs from `package.json`'s;
- `manifest.json` or `background.js` references a file the zip wouldn't
  include.

Pass `-- --out <path>` to write the zip elsewhere (CI uses this to name it
after the tag).

## License

GPL-2.0-or-later, matching the vendored `drupal-visual-debugger` library
(see `LICENSE`).
