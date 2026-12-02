#!/usr/bin/env node
// Development mode: mirrors a local drupal-visual-debugger checkout's dist/
// into node_modules/drupal-visual-debugger/dist/, once and then on every
// change. Run the library's own `npm run watch` alongside this; a page
// reload then re-injects the fresh build (background.js re-runs
// activateTab() on every same-origin load).
//
// Files are copied rather than symlinked because an unpacked extension
// can only load files inside its own folder, and how Chrome treats
// symlinks that point outside that folder isn't something to rely on.
//
// Usage: npm run dev [-- --once]
// Library location: ../drupal-visual-debugger-library, or VD_LIBRARY_DIR.
// Undo with `npm run dev:restore`, which reinstalls the pinned release.

import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, watch,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const once = process.argv.includes('--once');
const libraryDir = resolve(process.env.VD_LIBRARY_DIR || '../drupal-visual-debugger-library');
const sourceDist = join(libraryDir, 'dist');
const installedPackage = resolve('node_modules/drupal-visual-debugger');
const targetDist = join(installedPackage, 'dist');

if (!existsSync(installedPackage)) {
  console.error('node_modules/drupal-visual-debugger is missing; run `npm install` first.');
  process.exit(1);
}
if (!existsSync(sourceDist)) {
  console.error(`No dist/ at ${sourceDist}. Build the library first (npm run build or npm run watch there),`);
  console.error('or point VD_LIBRARY_DIR at your checkout.');
  process.exit(1);
}

// Copies via a temp file + rename so Chrome never reads a half-written file.
function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const src = join(from, entry);
    const dest = join(to, entry);
    if (statSync(src).isDirectory()) {
      copyTree(src, dest);
    } else {
      const tmp = `${dest}.dev-sync-tmp`;
      copyFileSync(src, tmp);
      renameSync(tmp, dest);
    }
  }
}

// Reads the copied bundle's banner: version, plus the compile time that
// dev builds (`npm run watch` / `build:dev`) stamp there.
function describeBuild() {
  const file = join(targetDist, 'visual-debugger.global.min.js');
  const head = existsSync(file) ? readFileSync(file, 'utf8').slice(0, 400) : '';
  const version = head.match(/ v(\d+\.\d+\.\d+\S*)/)?.[1] ?? 'unknown';
  const compiled = head.match(/DEV BUILD, compiled (\S+)/)?.[1];
  return compiled
    ? `v${version}, dev build compiled ${new Date(compiled).toLocaleTimeString()}`
    : `v${version}, NOT a dev build: no badge in the panel (use the library's npm run watch)`;
}

function sync() {
  try {
    copyTree(sourceDist, targetDist);
    console.log(`[${new Date().toLocaleTimeString()}] Synced library dist (${describeBuild()}) from ${sourceDist}`);
  } catch (error) {
    // The library may still be mid-write; the next change event retries.
    console.error('Sync failed:', error.message);
  }
}

sync();

if (!once) {
  // The library's watch build writes several files per rebuild; wait for
  // it to settle before copying.
  let timer = null;
  watch(sourceDist, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 300);
  });
  console.log('Watching for library rebuilds. Reload the debugged page to pick them up. Ctrl+C to stop.');
}
