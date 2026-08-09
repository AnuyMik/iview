'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  coordinateAt,
  zoomAt,
  surfacePosition,
  pixelCoordinate,
  gridAppearance,
  gridLinePositions,
} = require('../media/geometry');

test('zoom keeps the source coordinate below the pointer unchanged', () => {
  const before = { centerX: 1632, centerY: 1224, zoom: 0.25 };
  const pointer = { x: 240, y: 310 };
  const viewport = { width: 640, height: 800 };
  const expectedCoordinate = coordinateAt(before, pointer.x, pointer.y, viewport.width, viewport.height);
  const after = zoomAt(before, pointer.x, pointer.y, viewport.width, viewport.height, 1.5);
  const actualCoordinate = coordinateAt(after, pointer.x, pointer.y, viewport.width, viewport.height);
  assert.deepEqual(actualCoordinate, expectedCoordinate);
});

test('the same shared view maps the same coordinate in equal-sized panels', () => {
  const view = { centerX: 801.25, centerY: 602.75, zoom: 3.5 };
  const first = surfacePosition(view, 600, 700);
  const second = surfacePosition(view, 600, 700);
  assert.deepEqual(first, second);

  const coordinate = coordinateAt(view, 300, 350, 600, 700);
  assert.deepEqual(coordinate, { x: view.centerX, y: view.centerY });
});

test('1:1 surface placement aligns to whole display pixels', () => {
  const position = surfacePosition(
    { centerX: 100.5, centerY: 50.5, zoom: 1 },
    501,
    301,
    true,
  );
  assert.deepEqual(position, { left: 150, top: 100 });
});

test('maps a shared pointer coordinate to the exact integer source pixel', () => {
  assert.deepEqual(pixelCoordinate({ x: 123.999, y: 45.001 }, 640, 480), { x: 123, y: 45 });
  assert.equal(pixelCoordinate({ x: -0.001, y: 45 }, 640, 480), null);
  assert.equal(pixelCoordinate({ x: 640, y: 45 }, 640, 480), null);
});

test('shows the enabled pixel grid at every zoom and hides it only when disabled', () => {
  assert.equal(gridAppearance(0.001, true).visible, true);
  assert.equal(gridAppearance(1, true).visible, true);
  assert.equal(gridAppearance(8, false).visible, false);
});

test('keeps the toggled grid visible through maximum zoom', () => {
  assert.equal(gridAppearance(3, true).visible, true);
  assert.equal(gridAppearance(9, true).visible, true);
  assert.equal(gridAppearance(64, true).visible, true);
  assert.equal(gridAppearance(64, false).visible, false);
});

test('uses aligned integer source steps when pixels are smaller than the screen', () => {
  const appearance = gridAppearance(0.001, true);
  assert.equal(appearance.sourceStep, 1000);
  assert.equal(appearance.spacing, 1);
  assert.deepEqual(gridAppearance(1, true), { visible: true, spacing: 1, sourceStep: 1 });
  assert.deepEqual(gridAppearance(4.5, true), { visible: true, spacing: 4.5, sourceStep: 1 });
});

test('screen-space grid lines stay aligned to the transformed source origin', () => {
  const origin = -12.4;
  const spacing = 9.25;
  const positions = gridLinePositions(origin, spacing, 0, 80);
  assert.ok(positions.length > 0);
  for (const position of positions) {
    const sourceIndex = (position - origin) / spacing;
    assert.ok(Math.abs(sourceIndex - Math.round(sourceIndex)) < 1e-9);
  }
});
