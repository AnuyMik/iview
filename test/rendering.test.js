'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('uses nearest-neighbor rendering for every displayed image surface', () => {
  const css = fs.readFileSync('media/viewer.css', 'utf8');
  assert.match(css, /\.panel-surface\s*\{[^}]*image-rendering:\s*pixelated;/s);
  assert.match(css, /\.panel-surface\s*>\s*img,[\s\S]*?\.panel-surface\s*>\s*canvas\s*\{[^}]*image-rendering:\s*pixelated;/s);
  assert.doesNotMatch(css, /image-rendering:\s*(?:auto|smooth)/);
});

test('does not composite the pixel grid until its visible class is enabled', () => {
  const css = fs.readFileSync('media/viewer.css', 'utf8');
  assert.match(css, /\.pixel-grid\s*\{[^}]*display:\s*none;/s);
  assert.match(css, /\.pixel-grid\.visible\s*\{[^}]*display:\s*block;/s);
  const viewer = fs.readFileSync('media/viewer.js', 'utf8');
  assert.match(viewer, /document\.createElement\('canvas'\);\s*pixelGrid\.className = 'pixel-grid'/);
  assert.match(viewer, /cell\.append\(surface, pixelGrid, overlay, panelState\)/);
});

test('shows an explicit grid toggle that defaults to off', () => {
  const extension = fs.readFileSync('src/extension.js', 'utf8');
  const viewer = fs.readFileSync('media/viewer.js', 'utf8');
  assert.match(extension, /id="gridToggle"[^>]*aria-pressed="false"[^>]*>Grid: OFF</);
  assert.match(viewer, /gridEnabled: false/);
  assert.match(viewer, /persisted\.preferencesVersion === PREFERENCES_VERSION/);
  assert.match(viewer, /preferencesVersion: PREFERENCES_VERSION/);
  assert.match(viewer, /state\.gridEnabled \? 'Grid: ON' : 'Grid: OFF'/);
  assert.doesNotMatch(viewer, /visible from 300%/);
});
