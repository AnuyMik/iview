# Changelog

All notable changes to iView are documented in this file.

## 0.4.3

- Default the pixel grid to off for new viewer tabs.
- Keep the grid available from 0.1% through 6400% zoom.
- Draw every source-pixel boundary at 100% or higher and aligned integer source steps below 100%.
- Preserve the user's grid choice after the one-time default migration.

## 0.4.2

- Add `R` and a toolbar button to reload only the selected images.
- Preserve the shared zoom, center, and pointer position while reloading.
- Bypass stale resource caches without modifying source images.

## 0.4.1

- Replace the CSS pixel grid with a screen-space canvas overlay.
- Keep grid lines aligned and one physical pixel wide at high zoom levels.

## 0.4.0

- Add the optional pixel-grid overlay and its visible on/off state.

## 0.3.2

- Use nearest-neighbor rendering at every zoom level.

## 0.3.1

- Show the shared source coordinate and per-image RGB values under the pointer.

## 0.3.0

- Load only explicitly selected images without scanning neighboring files.
- Display every selected image in an adaptive synchronized grid.

## 0.2.0

- Add synchronized center, zoom, and pan across multiple image panels.

## 0.1.0

- Add a read-only custom editor for PPM/PNM and uncompressed BMP images.
- Decode large PPM and BMP files in a Web Worker.
