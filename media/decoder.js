(function initializeDecoder(root, factory) {
  'use strict';

  const api = factory();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    root.onmessage = (event) => {
      const { id, kind, buffer } = event.data;
      try {
        const result = kind === 'ppm'
          ? api.decodePPM(buffer)
          : api.decodeBMP(buffer);
        root.postMessage({ id, ok: true, result }, [result.pixels.buffer]);
      } catch (error) {
        root.postMessage({
          id,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    };
  }
})(globalThis, function decoderFactory() {
  'use strict';

  const WHITE_SPACE = new Set([9, 10, 11, 12, 13, 32]);

  function asBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    throw new Error('Expected an ArrayBuffer');
  }

  class TokenReader {
    constructor(bytes) {
      this.bytes = bytes;
      this.offset = 0;
    }

    skipSpaceAndComments() {
      while (this.offset < this.bytes.length) {
        if (WHITE_SPACE.has(this.bytes[this.offset])) {
          this.offset += 1;
          continue;
        }
        if (this.bytes[this.offset] === 35) {
          while (this.offset < this.bytes.length && this.bytes[this.offset] !== 10 && this.bytes[this.offset] !== 13) {
            this.offset += 1;
          }
          continue;
        }
        break;
      }
    }

    next() {
      this.skipSpaceAndComments();
      const start = this.offset;
      while (
        this.offset < this.bytes.length
        && !WHITE_SPACE.has(this.bytes[this.offset])
        && this.bytes[this.offset] !== 35
      ) {
        this.offset += 1;
      }
      if (start === this.offset) throw new Error('Unexpected end of PNM header');
      let value = '';
      for (let index = start; index < this.offset; index += 1) {
        value += String.fromCharCode(this.bytes[index]);
      }
      return value;
    }

    binaryDataOffset() {
      if (this.offset >= this.bytes.length || !WHITE_SPACE.has(this.bytes[this.offset])) {
        throw new Error('PNM header is missing its raster separator');
      }
      const first = this.bytes[this.offset++];
      if (first === 13 && this.bytes[this.offset] === 10) this.offset += 1;
      return this.offset;
    }
  }

  function positiveInteger(value, label) {
    if (!/^\d+$/.test(value)) throw new Error(`Invalid ${label}: ${value}`);
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`Invalid ${label}: ${value}`);
    return parsed;
  }

  function outputSize(width, height) {
    const sourcePixels = width * height;
    if (!Number.isSafeInteger(sourcePixels) || sourcePixels <= 0) {
      throw new Error('Image dimensions are too large');
    }
    if (sourcePixels * 4 > 2_147_483_647) {
      throw new Error('Image is too large for a lossless RGBA pixel buffer');
    }
    return { width, height };
  }

  function scaled(value, maxValue) {
    return Math.max(0, Math.min(255, Math.round((value * 255) / maxValue)));
  }

  function decodePPM(input) {
    const bytes = asBytes(input);
    const reader = new TokenReader(bytes);
    const magic = reader.next();
    if (!/^P[1-6]$/.test(magic)) throw new Error(`Unsupported PNM type: ${magic}`);

    const sourceWidth = positiveInteger(reader.next(), 'PNM width');
    const sourceHeight = positiveInteger(reader.next(), 'PNM height');
    const bitmap = magic === 'P1' || magic === 'P4';
    const maxValue = bitmap ? 1 : positiveInteger(reader.next(), 'PNM max value');
    if (maxValue > 65535) throw new Error(`Unsupported PNM max value: ${maxValue}`);

    const size = outputSize(sourceWidth, sourceHeight);
    const pixels = new Uint8ClampedArray(size.width * size.height * 4);
    const isAscii = magic === 'P1' || magic === 'P2' || magic === 'P3';

    if (isAscii) {
      decodeAsciiPNM(reader, magic, sourceWidth, sourceHeight, size.width, size.height, maxValue, pixels);
    } else {
      const dataOffset = reader.binaryDataOffset();
      decodeBinaryPNM(bytes, dataOffset, magic, sourceWidth, sourceHeight, size.width, size.height, maxValue, pixels);
    }

    return {
      width: size.width,
      height: size.height,
      sourceWidth,
      sourceHeight,
      pixels,
      format: magic,
    };
  }

  function decodeAsciiPNM(reader, magic, sourceWidth, sourceHeight, targetWidth, targetHeight, maxValue, output) {
    const channels = magic === 'P3' ? 3 : 1;
    const xTargets = new Map();
    for (let x = 0; x < targetWidth; x += 1) {
      xTargets.set(Math.min(sourceWidth - 1, Math.floor((x * sourceWidth) / targetWidth)), x);
    }
    const yTargets = new Map();
    for (let y = 0; y < targetHeight; y += 1) {
      yTargets.set(Math.min(sourceHeight - 1, Math.floor((y * sourceHeight) / targetHeight)), y);
    }

    for (let sourceY = 0; sourceY < sourceHeight; sourceY += 1) {
      const targetY = yTargets.get(sourceY);
      for (let sourceX = 0; sourceX < sourceWidth; sourceX += 1) {
        const redRaw = sampleNumber(reader.next(), maxValue);
        const greenRaw = channels === 3 ? sampleNumber(reader.next(), maxValue) : redRaw;
        const blueRaw = channels === 3 ? sampleNumber(reader.next(), maxValue) : redRaw;
        const targetX = xTargets.get(sourceX);
        if (targetX === undefined || targetY === undefined) continue;
        const offset = (targetY * targetWidth + targetX) * 4;
        if (magic === 'P1') {
          const tone = redRaw === 0 ? 255 : 0;
          output[offset] = tone;
          output[offset + 1] = tone;
          output[offset + 2] = tone;
        } else {
          output[offset] = scaled(redRaw, maxValue);
          output[offset + 1] = scaled(greenRaw, maxValue);
          output[offset + 2] = scaled(blueRaw, maxValue);
        }
        output[offset + 3] = 255;
      }
    }
  }

  function sampleNumber(token, maxValue) {
    if (!/^\d+$/.test(token)) throw new Error(`Invalid PNM sample: ${token}`);
    const value = Number(token);
    if (!Number.isSafeInteger(value) || value < 0 || value > maxValue) {
      throw new Error(`PNM sample ${token} is outside 0..${maxValue}`);
    }
    return value;
  }

  function decodeBinaryPNM(bytes, dataOffset, magic, sourceWidth, sourceHeight, targetWidth, targetHeight, maxValue, output) {
    const bytesPerSample = maxValue > 255 ? 2 : 1;
    const channels = magic === 'P6' ? 3 : 1;
    const bitmapStride = Math.ceil(sourceWidth / 8);
    const rowStride = magic === 'P4' ? bitmapStride : sourceWidth * channels * bytesPerSample;
    const required = dataOffset + rowStride * sourceHeight;
    if (required > bytes.length) throw new Error('PNM raster is truncated');

    const sample = (offset) => bytesPerSample === 1
      ? bytes[offset]
      : (bytes[offset] << 8) | bytes[offset + 1];

    for (let y = 0; y < targetHeight; y += 1) {
      const sourceY = Math.min(sourceHeight - 1, Math.floor((y * sourceHeight) / targetHeight));
      for (let x = 0; x < targetWidth; x += 1) {
        const sourceX = Math.min(sourceWidth - 1, Math.floor((x * sourceWidth) / targetWidth));
        const destination = (y * targetWidth + x) * 4;
        if (magic === 'P4') {
          const packed = bytes[dataOffset + sourceY * bitmapStride + (sourceX >> 3)];
          const tone = ((packed >> (7 - (sourceX & 7))) & 1) === 1 ? 0 : 255;
          output[destination] = tone;
          output[destination + 1] = tone;
          output[destination + 2] = tone;
        } else {
          const source = dataOffset + sourceY * rowStride + sourceX * channels * bytesPerSample;
          const red = sample(source);
          const green = channels === 3 ? sample(source + bytesPerSample) : red;
          const blue = channels === 3 ? sample(source + bytesPerSample * 2) : red;
          output[destination] = scaled(red, maxValue);
          output[destination + 1] = scaled(green, maxValue);
          output[destination + 2] = scaled(blue, maxValue);
        }
        output[destination + 3] = 255;
      }
    }
  }

  function decodeBMP(input) {
    const bytes = asBytes(input);
    if (bytes.byteLength < 54 || bytes[0] !== 66 || bytes[1] !== 77) {
      throw new Error('Not a Windows BMP file');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pixelOffset = view.getUint32(10, true);
    const dibSize = view.getUint32(14, true);
    if (dibSize < 40 || 14 + dibSize > bytes.length) {
      throw new Error(`Unsupported BMP header size: ${dibSize}`);
    }

    const signedWidth = view.getInt32(18, true);
    const signedHeight = view.getInt32(22, true);
    const sourceWidth = Math.abs(signedWidth);
    const sourceHeight = Math.abs(signedHeight);
    const topDown = signedHeight < 0;
    const planes = view.getUint16(26, true);
    const bitsPerPixel = view.getUint16(28, true);
    const compression = view.getUint32(30, true);
    const colorsUsed = view.getUint32(46, true);

    if (planes !== 1 || sourceWidth === 0 || sourceHeight === 0) throw new Error('Invalid BMP dimensions');
    if (![1, 4, 8, 16, 24, 32].includes(bitsPerPixel)) {
      throw new Error(`Unsupported BMP bit depth: ${bitsPerPixel}`);
    }
    if (compression !== 0 && compression !== 3) {
      throw new Error(`Unsupported compressed BMP (compression ${compression})`);
    }
    if (compression === 3 && bitsPerPixel !== 16 && bitsPerPixel !== 32) {
      throw new Error('BMP bitfields are only supported for 16/32-bit images');
    }

    const rowStride = Math.floor((bitsPerPixel * sourceWidth + 31) / 32) * 4;
    if (pixelOffset > bytes.length || pixelOffset + rowStride * sourceHeight > bytes.length) {
      throw new Error('BMP pixel data is truncated');
    }

    const palette = readPalette(view, bytes.length, dibSize, bitsPerPixel, colorsUsed, pixelOffset);
    const masks = readMasks(view, bytes.length, dibSize, bitsPerPixel, compression);
    const size = outputSize(sourceWidth, sourceHeight);
    const pixels = new Uint8ClampedArray(size.width * size.height * 4);

    for (let y = 0; y < size.height; y += 1) {
      const logicalY = Math.min(sourceHeight - 1, Math.floor((y * sourceHeight) / size.height));
      const storedY = topDown ? logicalY : sourceHeight - 1 - logicalY;
      const row = pixelOffset + storedY * rowStride;
      for (let x = 0; x < size.width; x += 1) {
        const sourceX = Math.min(sourceWidth - 1, Math.floor((x * sourceWidth) / size.width));
        const destination = (y * size.width + x) * 4;
        writeBmpPixel(view, bytes, row, sourceX, bitsPerPixel, compression, palette, masks, pixels, destination);
      }
    }

    return {
      width: size.width,
      height: size.height,
      sourceWidth,
      sourceHeight,
      pixels,
      format: `BMP ${bitsPerPixel}-bit`,
    };
  }

  function readPalette(view, byteLength, dibSize, bitsPerPixel, colorsUsed, pixelOffset) {
    if (bitsPerPixel > 8) return null;
    const count = colorsUsed || (1 << bitsPerPixel);
    const start = 14 + dibSize;
    if (start + count * 4 > byteLength || start + count * 4 > pixelOffset) {
      throw new Error('BMP color palette is truncated');
    }
    const palette = new Uint8ClampedArray(count * 4);
    for (let index = 0; index < count; index += 1) {
      const source = start + index * 4;
      const destination = index * 4;
      palette[destination] = view.getUint8(source + 2);
      palette[destination + 1] = view.getUint8(source + 1);
      palette[destination + 2] = view.getUint8(source);
      palette[destination + 3] = 255;
    }
    return palette;
  }

  function readMasks(view, byteLength, dibSize, bitsPerPixel, compression) {
    if (compression !== 3) {
      return bitsPerPixel === 16
        ? { red: 0x7c00, green: 0x03e0, blue: 0x001f, alpha: 0 }
        : null;
    }
    const start = dibSize >= 52 ? 14 + 40 : 14 + dibSize;
    if (start + 12 > byteLength) throw new Error('BMP bit masks are truncated');
    return {
      red: view.getUint32(start, true),
      green: view.getUint32(start + 4, true),
      blue: view.getUint32(start + 8, true),
      alpha: dibSize >= 56 && start + 16 <= byteLength ? view.getUint32(start + 12, true) : 0,
    };
  }

  function maskChannel(value, mask, fallback) {
    if (!mask) return fallback;
    let shift = 0;
    let shiftedMask = mask >>> 0;
    while ((shiftedMask & 1) === 0 && shift < 32) {
      shiftedMask >>>= 1;
      shift += 1;
    }
    if (shiftedMask === 0) return fallback;
    const component = ((value & mask) >>> shift) >>> 0;
    return Math.round((component * 255) / shiftedMask);
  }

  function writeBmpPixel(view, bytes, row, x, bitsPerPixel, compression, palette, masks, output, destination) {
    let red;
    let green;
    let blue;
    let alpha = 255;

    if (bitsPerPixel <= 8) {
      let index;
      if (bitsPerPixel === 8) index = bytes[row + x];
      else if (bitsPerPixel === 4) index = (bytes[row + (x >> 1)] >> ((1 - (x & 1)) * 4)) & 0x0f;
      else index = (bytes[row + (x >> 3)] >> (7 - (x & 7))) & 1;
      const paletteOffset = index * 4;
      if (!palette || paletteOffset + 3 >= palette.length) throw new Error(`BMP palette index out of range: ${index}`);
      red = palette[paletteOffset];
      green = palette[paletteOffset + 1];
      blue = palette[paletteOffset + 2];
    } else if (bitsPerPixel === 24) {
      const source = row + x * 3;
      blue = bytes[source];
      green = bytes[source + 1];
      red = bytes[source + 2];
    } else if (bitsPerPixel === 32 && compression === 0) {
      const source = row + x * 4;
      blue = bytes[source];
      green = bytes[source + 1];
      red = bytes[source + 2];
    } else {
      const source = row + x * (bitsPerPixel / 8);
      const value = bitsPerPixel === 16 ? view.getUint16(source, true) : view.getUint32(source, true);
      red = maskChannel(value, masks.red, 0);
      green = maskChannel(value, masks.green, 0);
      blue = maskChannel(value, masks.blue, 0);
      alpha = maskChannel(value, masks.alpha, 255);
    }

    output[destination] = red;
    output[destination + 1] = green;
    output[destination + 2] = blue;
    output[destination + 3] = alpha;
  }

  return { decodePPM, decodeBMP };
});
