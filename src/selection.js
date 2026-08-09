'use strict';

const path = require('node:path');

const IMAGE_EXTENSIONS = new Set([
  '.ppm', '.pgm', '.pbm', '.pnm', '.bmp', '.dib',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico',
]);

function extensionOf(name) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function selectedImageUris(primary, selected) {
  const candidates = Array.isArray(primary)
    ? primary
    : Array.isArray(selected) && selected.length
      ? selected
      : primary
        ? [primary]
        : [];
  const result = [];
  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.toString !== 'function' || typeof candidate.path !== 'string') continue;
    if (!IMAGE_EXTENSIONS.has(extensionOf(candidate.path))) continue;
    const key = candidate.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(candidate);
  }
  return result;
}

function uriBasename(uri) {
  return path.posix.basename(uri.path);
}

module.exports = { IMAGE_EXTENSIONS, extensionOf, selectedImageUris, uriBasename };
