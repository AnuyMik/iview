'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { decodePPM, decodeBMP } = require('../media/decoder');

function bytes(text) {
  return new TextEncoder().encode(text);
}

function pixel(result, x, y) {
  const offset = (y * result.width + x) * 4;
  return Array.from(result.pixels.slice(offset, offset + 4));
}

test('decodes ASCII PPM with comments', () => {
  const result = decodePPM(bytes('P3\n# sample\n2 1\n15\n15 0 0   0 15 3\n'));
  assert.equal(result.format, 'P3');
  assert.deepEqual(pixel(result, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixel(result, 1, 0), [0, 255, 51, 255]);
});

test('decodes 16-bit binary PGM using big-endian samples', () => {
  const header = bytes('P5\n2 1\n1023\n');
  const input = new Uint8Array(header.length + 4);
  input.set(header);
  input.set([0x00, 0x00, 0x03, 0xff], header.length);
  const result = decodePPM(input);
  assert.deepEqual(pixel(result, 0, 0), [0, 0, 0, 255]);
  assert.deepEqual(pixel(result, 1, 0), [255, 255, 255, 255]);
});

test('decodes packed PBM bits', () => {
  const header = bytes('P4\n8 1\n');
  const input = new Uint8Array(header.length + 1);
  input.set(header);
  input[header.length] = 0b10100000;
  const result = decodePPM(input);
  assert.deepEqual(pixel(result, 0, 0), [0, 0, 0, 255]);
  assert.deepEqual(pixel(result, 1, 0), [255, 255, 255, 255]);
  assert.deepEqual(pixel(result, 2, 0), [0, 0, 0, 255]);
});

test('preserves every PPM pixel without downsampling', () => {
  const header = bytes('P6\n4 2\n255\n');
  const raster = new Uint8Array(4 * 2 * 3);
  raster.fill(128);
  const input = new Uint8Array(header.length + raster.length);
  input.set(header);
  input.set(raster, header.length);
  const result = decodePPM(input);
  assert.deepEqual([result.width, result.height], [4, 2]);
  assert.deepEqual(pixel(result, 3, 1), [128, 128, 128, 255]);
});

test('does not resize a panoramic image', () => {
  const header = bytes('P4\n20000 1\n');
  const input = new Uint8Array(header.length + 2500);
  input.set(header);
  const result = decodePPM(input);
  assert.deepEqual([result.width, result.height], [20000, 1]);
});

function make24BitBmp() {
  const width = 2;
  const height = 2;
  const rowStride = 8;
  const result = new Uint8Array(54 + rowStride * height);
  const view = new DataView(result.buffer);
  result.set([0x42, 0x4d]);
  view.setUint32(2, result.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, rowStride * height, true);
  // Stored bottom-up: blue, white / red, green.
  result.set([255, 0, 0, 255, 255, 255, 0, 0], 54);
  result.set([0, 0, 255, 0, 255, 0, 0, 0], 62);
  return result;
}

test('decodes bottom-up 24-bit BMP and row padding', () => {
  const result = decodeBMP(make24BitBmp());
  assert.equal(result.format, 'BMP 24-bit');
  assert.deepEqual(pixel(result, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixel(result, 1, 0), [0, 255, 0, 255]);
  assert.deepEqual(pixel(result, 0, 1), [0, 0, 255, 255]);
  assert.deepEqual(pixel(result, 1, 1), [255, 255, 255, 255]);
});

test('rejects unsupported compressed BMP data', () => {
  const input = make24BitBmp();
  new DataView(input.buffer).setUint32(30, 1, true);
  assert.throws(() => decodeBMP(input), /Unsupported compressed BMP/);
});
