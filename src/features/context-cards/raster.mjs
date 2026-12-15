const header = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export function rasterSize(bytes, extension) {
  if (extension === '.webp') {
    if (bytes.length < 30 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
        bytes.toString('ascii', 8, 12) !== 'WEBP') return null;
    const format = bytes.toString('ascii', 12, 16);
    if (format === 'VP8X' && !(bytes[20] & 2)) {
      return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    }
    if (format === 'VP8L' && bytes[20] === 0x2f) {
      const bits = bytes.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
    if (format === 'VP8 ' && bytes.readUIntLE(23, 3) === 0x2a019d) {
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    }
    return null;
  }
  if (extension === '.png') {
    if (bytes.length >= 24 && bytes.subarray(0, 8).equals(header) &&
        bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR') {
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    }
    return null;
  }
  if (!['.jpg', '.jpeg'].includes(extension) || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  // Read only the frame header before asking the image decoder to allocate pixels.
  let offset = 2;
  while (offset + 3 < bytes.length && bytes[offset] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (frameMarkers.has(marker) && length >= 8) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += length;
  }
  return null;
}

export function safeDimensions(size) {
  return size && size.width >= 1 && size.height >= 1 &&
    size.width <= 8192 && size.height <= 8192 && size.width * size.height <= 20_000_000;
}
