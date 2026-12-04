#!/usr/bin/env node
// Builds the Chrome Web Store upload: a zip with manifest.json at its root
// holding only what the extension loads at runtime, plus LICENSE (GPL
// requires it to travel with the distributed copy). Used by
// `npm run package` and by .github/workflows/release.yml.
//
// Refuses to package when node_modules holds a dev-synced library
// (`npm run dev`) or a version other than the one package-lock.json pins:
// run `npm ci` first.
//
// Usage: npm run package [-- --out <zip path>]
// Default output: release/drupal-visual-debugger-extension-<version>.zip

import { execFileSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const LIB_DIST = 'node_modules/drupal-visual-debugger/dist';

// Everything shipped, relative to the project root.
const FILES = [
  'manifest.json',
  'background.js',
  'content/init.js',
  'LICENSE',
  ...readdirSync('icons').filter((name) => name.endsWith('.png')).map((name) => `icons/${name}`),
  `${LIB_DIST}/visual-debugger.global.min.js`,
  `${LIB_DIST}/visual-debugger.min.css`,
  `${LIB_DIST}/visual-debugger.fonts.css`,
  ...(existsSync(`${LIB_DIST}/fonts`) ? readdirSync(`${LIB_DIST}/fonts`).map((name) => `${LIB_DIST}/fonts/${name}`) : []),
];

const fail = (message) => {
  console.error(`package: ${message}`);
  process.exit(1);
};
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

// ---- Checks -----------------------------------------------------------------

const pkg = readJson('package.json');
const manifest = readJson('manifest.json');
if (manifest.version !== pkg.version) {
  fail(`manifest.json version (${manifest.version}) differs from package.json (${pkg.version}).`);
}

const pinned = readJson('package-lock.json').packages?.['node_modules/drupal-visual-debugger']?.version;
const libraryJs = `${LIB_DIST}/visual-debugger.global.min.js`;
if (!existsSync(libraryJs)) fail('the library is not installed; run `npm ci`.');
const banner = readFileSync(libraryJs, 'utf8').slice(0, 400);
const installed = banner.match(/ v(\d+\.\d+\.\d+\S*)/)?.[1];
if (/DEV BUILD/.test(banner)) {
  fail('node_modules holds a dev build of the library (from `npm run dev`); run `npm ci` first.');
}
if (installed !== pinned) {
  fail(`installed library is v${installed}, package-lock.json pins v${pinned}; run \`npm ci\` first.`);
}

// Every file the manifest or background.js names must be in the zip, so a
// new reference can't be forgotten here.
const referenced = [
  manifest.background?.service_worker,
  ...Object.values(manifest.action?.default_icon ?? {}),
  ...Object.values(manifest.icons ?? {}),
  ...[...readFileSync('background.js', 'utf8').matchAll(/'((?:node_modules|content)\/[^'*]+\.(?:js|css))'/g)].map((m) => m[1]),
].filter(Boolean);
const missingFromList = referenced.filter((path) => !FILES.includes(path));
if (missingFromList.length) fail(`referenced but not packaged: ${missingFromList.join(', ')}`);
const missingOnDisk = FILES.filter((path) => !existsSync(path));
if (missingOnDisk.length) fail(`missing on disk: ${missingOnDisk.join(', ')}`);

// ---- Zip --------------------------------------------------------------------

const outArg = process.argv.indexOf('--out');
const out = resolve(outArg > -1 ? process.argv[outArg + 1] : `release/${pkg.name}-${pkg.version}.zip`);
mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });

// Staged copy, so the zip holds exactly FILES and nothing else that
// happens to sit in those folders (e.g. .DS_Store).
const staging = mkdtempSync(join(tmpdir(), 'vd-extension-'));
try {
  FILES.forEach((path) => {
    mkdirSync(dirname(join(staging, path)), { recursive: true });
    copyFileSync(path, join(staging, path));
  });
  // -X: no macOS/Unix extra attributes; -q: quiet.
  execFileSync('zip', ['-X', '-q', '-r', out, '.'], { cwd: staging, stdio: 'inherit' });
} finally {
  rmSync(staging, { recursive: true, force: true });
}

const kb = (statSync(out).size / 1024).toFixed(1);
console.log(`Packaged v${pkg.version} (library v${installed}), ${FILES.length} files, ${kb} KB:`);
console.log(`  ${out}`);
