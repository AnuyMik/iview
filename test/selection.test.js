'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { selectedImageUris, uriBasename } = require('../src/selection');

function uri(path) {
  return {
    path,
    toString() { return `file://${path}`; },
  };
}

test('uses only the explicitly selected supported image URIs', () => {
  const primary = uri('/images/a.bmp');
  const selected = [primary, uri('/other/b.ppm'), uri('/images/notes.txt'), primary];
  assert.deepEqual(
    selectedImageUris(primary, selected).map((item) => item.path),
    ['/images/a.bmp', '/other/b.ppm'],
  );
});

test('does not infer neighboring files from a single URI', () => {
  const primary = uri('/images/frame1.bmp');
  assert.deepEqual(selectedImageUris(primary).map((item) => item.path), ['/images/frame1.bmp']);
});

test('preserves explicit selection order and supports uppercase extensions', () => {
  const selected = [uri('/b/second.PPM'), uri('/a/first.BMP')];
  assert.deepEqual(selectedImageUris(selected).map((item) => item.path), ['/b/second.PPM', '/a/first.BMP']);
  assert.equal(uriBasename(selected[0]), 'second.PPM');
});
