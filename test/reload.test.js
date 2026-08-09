'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('registers R only for an active iView custom editor', () => {
  const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.ok(manifest.contributes.commands.some((entry) => entry.command === 'iview.reload'));
  assert.ok(manifest.contributes.keybindings.some((entry) => (
    entry.command === 'iview.reload'
      && entry.key === 'r'
      && entry.when === 'activeCustomEditorId == iview.imagePreview'
  )));
});

test('reload bypasses caches and preserves the shared manual view', () => {
  const viewer = fs.readFileSync('media/viewer.js', 'utf8');
  assert.match(viewer, /function reloadSelection\(\) \{\s*return loadSelection\(true\);/);
  assert.match(viewer, /cache: 'no-store'/);
  assert.match(viewer, /iviewReload=/);
  assert.match(viewer, /if \(!preserveView\) \{\s*state\.zoomMode = 'fit';/);
  assert.match(viewer, /else \{\s*state\.zoomMode = 'manual';/);
  assert.match(viewer, /message\?\.type === 'reload'/);
  assert.match(viewer, /r: \(\) => void reloadSelection\(\)/);
});

test('exposes reload in the iView toolbar', () => {
  const extension = fs.readFileSync('src/extension.js', 'utf8');
  assert.match(extension, /id="reloadButton"[^>]*Reload selected files \(R\)[^>]*>Reload</);
});
