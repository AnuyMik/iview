(function initializeGeometry(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.IViewGeometry = api;
})(globalThis, function geometryFactory() {
  'use strict';

  function coordinateAt(view, pointX, pointY, viewportWidth, viewportHeight) {
    return {
      x: view.centerX + (pointX - viewportWidth / 2) / view.zoom,
      y: view.centerY + (pointY - viewportHeight / 2) / view.zoom,
    };
  }

  function zoomAt(view, pointX, pointY, viewportWidth, viewportHeight, nextZoom) {
    const coordinate = coordinateAt(view, pointX, pointY, viewportWidth, viewportHeight);
    return {
      centerX: coordinate.x - (pointX - viewportWidth / 2) / nextZoom,
      centerY: coordinate.y - (pointY - viewportHeight / 2) / nextZoom,
      zoom: nextZoom,
    };
  }

  function surfacePosition(view, viewportWidth, viewportHeight, alignToPixel = false) {
    const align = alignToPixel ? Math.round : (value) => value;
    return {
      left: align(viewportWidth / 2 - view.centerX * view.zoom),
      top: align(viewportHeight / 2 - view.centerY * view.zoom),
    };
  }

  function pixelCoordinate(coordinate, width, height) {
    const x = Math.floor(coordinate.x);
    const y = Math.floor(coordinate.y);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
  }

  function gridAppearance(zoom, enabled) {
    const sourceStep = Math.max(1, Math.ceil(1 / zoom));
    return {
      visible: Boolean(enabled),
      spacing: zoom * sourceStep,
      sourceStep,
    };
  }

  function gridLinePositions(origin, spacing, minimum, maximum) {
    if (!(spacing > 0) || maximum < minimum) return [];
    const positions = [];
    const firstIndex = Math.ceil((minimum - origin) / spacing);
    for (let position = origin + firstIndex * spacing; position <= maximum; position += spacing) {
      positions.push(position);
    }
    return positions;
  }

  return {
    coordinateAt,
    zoomAt,
    surfacePosition,
    pixelCoordinate,
    gridAppearance,
    gridLinePositions,
  };
});
