const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Standard IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Normalizes a relative ZIP archive entry path and rejects unsafe traversal segments.
 */
export function normalizeZipEntryName(rawName) {
  const normalized = String(rawName ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();

  if (!normalized) {
    throw new Error('ZIP entry name cannot be empty.');
  }

  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === '.' || seg === '..')) {
    throw new Error(`Unsafe ZIP entry path "${rawName}".`);
  }
  return segments.join('/');
}

function toDosTimeAndDate(dateInput = new Date()) {
  const d = dateInput instanceof Date && Number.isFinite(dateInput.getTime())
    ? dateInput
    : new Date();
  const year = Math.max(1980, Math.min(2107, d.getUTCFullYear()));
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = Math.floor(d.getUTCSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return textEncoder.encode(String(data ?? ''));
}

/**
 * Builds a valid uncompressed (STORE method 0) ZIP archive with UTF-8 paths and IEEE CRC-32 checksums.
 * Pure JS implementation usable in both Browser ESM and Node.js ESM with zero external dependencies.
 *
 * @param {Array<{ name: string, data: Uint8Array | string }>} entries
 * @param {{ modifiedAt?: Date }} [options]
 * @returns {Uint8Array}
 */
export function buildZipArchive(entries = [], options = {}) {
  if (!Array.isArray(entries)) {
    throw new TypeError('buildZipArchive requires an array of entries.');
  }

  const { dosTime, dosDate } = toDosTimeAndDate(options.modifiedAt);
  const seenNames = new Set();
  const prepared = [];

  for (const entry of entries) {
    const cleanName = normalizeZipEntryName(entry?.name);
    if (seenNames.has(cleanName)) {
      throw new Error(`Duplicate ZIP entry "${cleanName}".`);
    }
    seenNames.add(cleanName);
    const nameBytes = textEncoder.encode(cleanName);
    const payload = toUint8Array(entry?.data);
    const crc = computeCrc32(payload);
    prepared.push({
      name: cleanName,
      nameBytes,
      payload,
      crc,
      offset: 0,
    });
  }

  let localSize = 0;
  let centralSize = 0;
  for (const item of prepared) {
    localSize += 30 + item.nameBytes.length + item.payload.length;
    centralSize += 46 + item.nameBytes.length;
  }

  const totalSize = localSize + centralSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let cursor = 0;
  for (const item of prepared) {
    item.offset = cursor;
    // Local File Header (30 bytes + name)
    view.setUint32(cursor, 0x04034b50, true);
    view.setUint16(cursor + 4, 20, true); // Version needed: 2.0
    view.setUint16(cursor + 6, 0x0800, true); // Bit 11: UTF-8 filenames
    view.setUint16(cursor + 8, 0, true); // Compression: 0 (STORE)
    view.setUint16(cursor + 10, dosTime, true);
    view.setUint16(cursor + 12, dosDate, true);
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.payload.length, true);
    view.setUint32(cursor + 22, item.payload.length, true);
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true); // Extra field length
    out.set(item.nameBytes, cursor + 30);
    cursor += 30 + item.nameBytes.length;
    out.set(item.payload, cursor);
    cursor += item.payload.length;
  }

  const centralOffset = cursor;
  for (const item of prepared) {
    // Central Directory File Header (46 bytes + name)
    view.setUint32(cursor, 0x02014b50, true);
    view.setUint16(cursor + 4, 20, true); // Version made by
    view.setUint16(cursor + 6, 20, true); // Version needed
    view.setUint16(cursor + 8, 0x0800, true); // UTF-8
    view.setUint16(cursor + 10, 0, true); // STORE
    view.setUint16(cursor + 12, dosTime, true);
    view.setUint16(cursor + 14, dosDate, true);
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.payload.length, true);
    view.setUint32(cursor + 24, item.payload.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // Extra
    view.setUint16(cursor + 32, 0, true); // Comment
    view.setUint16(cursor + 34, 0, true); // Disk number
    view.setUint16(cursor + 36, 0, true); // Internal attrs
    view.setUint32(cursor + 38, 0, true); // External attrs
    view.setUint32(cursor + 42, item.offset, true);
    out.set(item.nameBytes, cursor + 46);
    cursor += 46 + item.nameBytes.length;
  }

  // End of Central Directory Record (22 bytes)
  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, prepared.length, true);
  view.setUint16(cursor + 10, prepared.length, true);
  view.setUint32(cursor + 12, centralSize, true);
  view.setUint32(cursor + 16, centralOffset, true);
  view.setUint16(cursor + 20, 0, true);

  return out;
}

/**
 * Parses and verifies CRC-32 checksums of a STORE ZIP archive generated by buildZipArchive.
 * @param {Uint8Array} zipBytes
 * @returns {Array<{ name: string, data: Uint8Array, text: string, crc: number, size: number }>}
 */
export function parseZipArchive(zipBytes) {
  const bytes = toUint8Array(zipBytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22) {
    throw new Error('Invalid ZIP buffer: too small.');
  }

  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP buffer: End of Central Directory not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries = [];
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Invalid ZIP Central Directory signature.');
    }
    const compression = view.getUint16(cursor + 10, true);
    if (compression !== 0) {
      throw new Error(`Unsupported compression method ${compression}.`);
    }
    const expectedCrc = view.getUint32(cursor + 16, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);

    const rawName = textDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const cleanName = normalizeZipEntryName(rawName);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid local header signature for "${cleanName}".`);
    }
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + size;
    if (dataEnd > bytes.length) {
      throw new Error(`Truncated ZIP entry "${cleanName}".`);
    }
    const payload = bytes.subarray(dataStart, dataEnd);
    const actualCrc = computeCrc32(payload);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for "${cleanName}".`);
    }

    entries.push({
      name: cleanName,
      data: payload,
      text: textDecoder.decode(payload),
      crc: actualCrc,
      crcValid: true,
      size,
    });
  }

  return entries;
}
