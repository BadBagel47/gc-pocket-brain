// Reads the files in a ZIP archive (as made by geocaching.com for Pocket
// Queries). Uses the browser's built-in DecompressionStream, so no library
// is needed. Supports "stored" and "deflate" entries, which is all PQs use.

const MAX_ENTRY = 200 * 1024 * 1024; // refuse absurd sizes (zip bombs)

/** True if the bytes start like a ZIP file. */
export function isZip(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5) && (bytes[3] === 4 || bytes[3] === 6);
}

function findEndOfCentralDirectory(view) {
  // The record is at least 22 bytes and may be followed by a comment of up to 64 KB.
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let i = view.byteLength - 22; i >= min; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

async function inflate(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open zip files. Unzip it first and import the .gpx files.');
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    // Stop early on a file that unpacks to far more than it says (a "zip bomb").
    if (total > MAX_ENTRY) { reader.cancel().catch(() => {}); throw new Error('A file in the zip is too large.'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/**
 * List and extract the files in a ZIP.
 * Returns [{ name, bytes }] for regular files (folders are skipped).
 */
export async function unzip(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(view);
  if (eocd === -1) throw new Error('The zip file is damaged or incomplete.');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const files = [];
  const decoder = new TextDecoder();

  for (let n = 0; n < count; n += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('The zip file is password protected.');
    if (size > MAX_ENTRY) throw new Error('A file in the zip is too large.');
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('The zip file is damaged.');
    const localName = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localName + localExtra;
    if (start + compSize > bytes.length) throw new Error('The zip file is incomplete.');
    const data = bytes.subarray(start, start + compSize);

    let out;
    if (method === 0) out = data.slice();
    else if (method === 8) out = await inflate(data);
    else throw new Error('The zip file uses a packing method this app cannot read.');
    files.push({ name, bytes: out });
  }
  return files;
}
