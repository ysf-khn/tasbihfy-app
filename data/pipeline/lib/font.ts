import { readFileSync } from 'node:fs';

/**
 * Minimal TrueType reader — just enough to answer "does this font map this
 * codepoint?". Used by `verify.ts` to prove no ayah will render as tofu, which
 * is not something to find out on a device.
 */

type TableDirectory = Record<string, number>;

function tableOffsets(buffer: Buffer): TableDirectory {
  const numTables = buffer.readUInt16BE(4);
  const tables: TableDirectory = {};
  for (let i = 0; i < numTables; i++) {
    const offset = 12 + i * 16;
    tables[buffer.toString('ascii', offset, offset + 4)] = buffer.readUInt32BE(offset + 8);
  }
  return tables;
}

/** Every codepoint the font's cmap maps (formats 4 and 12). */
export function mappedCodepoints(file: string): Set<number> {
  const buffer = readFileSync(file);
  const cmap = tableOffsets(buffer).cmap;
  if (cmap === undefined) throw new Error(`${file} has no cmap table`);

  const codepoints = new Set<number>();
  const subtableCount = buffer.readUInt16BE(cmap + 2);

  for (let i = 0; i < subtableCount; i++) {
    const subtable = cmap + buffer.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = buffer.readUInt16BE(subtable);

    if (format === 4) {
      const segCountX2 = buffer.readUInt16BE(subtable + 6);
      const endBase = subtable + 14;
      const startBase = endBase + segCountX2 + 2;
      for (let seg = 0; seg < segCountX2 / 2; seg++) {
        const start = buffer.readUInt16BE(startBase + seg * 2);
        const end = buffer.readUInt16BE(endBase + seg * 2);
        if (start === 0xffff) continue;
        for (let cp = start; cp <= end; cp++) codepoints.add(cp);
      }
    } else if (format === 12) {
      const groups = buffer.readUInt32BE(subtable + 12);
      for (let group = 0; group < groups; group++) {
        const offset = subtable + 16 + group * 12;
        const start = buffer.readUInt32BE(offset);
        const end = buffer.readUInt32BE(offset + 4);
        for (let cp = start; cp <= end; cp++) codepoints.add(cp);
      }
    }
  }
  return codepoints;
}

/** The font's family name (name table, nameID 1). */
export function familyName(file: string): string {
  const buffer = readFileSync(file);
  const name = tableOffsets(buffer).name;
  if (name === undefined) return '(no name table)';

  const count = buffer.readUInt16BE(name + 2);
  const storage = name + buffer.readUInt16BE(name + 4);
  for (let i = 0; i < count; i++) {
    const record = name + 6 + i * 12;
    if (buffer.readUInt16BE(record + 6) !== 1) continue;
    const platform = buffer.readUInt16BE(record);
    const length = buffer.readUInt16BE(record + 8);
    const offset = buffer.readUInt16BE(record + 10);
    const raw = buffer.subarray(storage + offset, storage + offset + length);
    return (platform === 3 ? Buffer.from(raw).swap16().toString('utf16le') : raw.toString('latin1')).trim();
  }
  return '(unnamed)';
}
