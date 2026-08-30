/**
 * `npm run data:inspect`
 *
 * Reports what is in `data/sources/`, how each file was identified, which
 * manifest entries are still missing, and which files could not be placed.
 * Run this after downloading from QUL and before `npm run data:build`.
 */

import { existsSync, writeFileSync } from 'node:fs';

import { SOURCES } from '../manifest.ts';
import {
  discover,
  formatBytes,
  MAPPING_FILE,
  resolve,
  SOURCES_DIR,
  unclaimed,
  type DiscoveredFile,
} from './lib/sources.ts';

const argv = new Set(process.argv.slice(2));
const verbose = argv.has('--verbose');
const writeMapping = argv.has('--write-mapping');

function describe(file: DiscoveredFile): string {
  const tables = file.tables.map((t) => `${t.name}(${t.rows})`).join(' ');
  return `${file.kind ?? 'UNKNOWN'} — ${tables}`;
}

const files = discover();

if (files.length === 0) {
  console.log(`No .db files found in ${SOURCES_DIR}/.`);
  console.log('Download the resources listed in data/README.md, then re-run this.');
  process.exit(0);
}

const resolutions = resolve(files);

console.log(`\nFound ${files.length} database file(s) in ${SOURCES_DIR}/\n`);
console.log('RESOLVED');
for (const { spec, file, via } of resolutions) {
  if (!file) continue;
  console.log(`  ${spec.key.padEnd(28)} ${file.name}  [${via}, ${formatBytes(file.bytes)}]`);
  if (verbose) {
    for (const table of file.tables) {
      console.log(`      ${table.name}: ${table.rows} rows — ${table.columns.join(', ')}`);
    }
  }
}

const missing = resolutions.filter((r) => !r.file);
if (missing.length > 0) {
  console.log('\nMISSING');
  for (const { spec } of missing) {
    const flag = spec.required ? 'required' : 'optional';
    console.log(`  ${spec.key.padEnd(28)} ${spec.label}  [${flag}]`);
    console.log(`      ${spec.url}`);
  }
}

const leftovers = unclaimed(files, resolutions);
if (leftovers.length > 0) {
  console.log('\nUNPLACED — these files matched no manifest entry');
  for (const file of leftovers) {
    console.log(`  ${file.name}`);
    console.log(`      ${describe(file)}`);
  }
  console.log(`\n  Map them explicitly by adding entries to ${MAPPING_FILE}:`);
  console.log('      { "translation.ur.junagarhi": "<file name>.db" }');
}

if (writeMapping) {
  if (existsSync(MAPPING_FILE)) {
    console.log(`\n${MAPPING_FILE} already exists — not overwriting.`);
  } else {
    const scaffold = Object.fromEntries(
      resolutions.map(({ spec, file }) => [spec.key, file?.name ?? ''])
    );
    writeFileSync(MAPPING_FILE, `${JSON.stringify(scaffold, null, 2)}\n`);
    console.log(`\nWrote ${MAPPING_FILE}. Fill in any blank values and re-run.`);
  }
}

const missingRequired = missing.filter((r) => r.spec.required).length;
console.log(
  `\n${resolutions.length - missing.length}/${SOURCES.length} resolved, ` +
    `${missingRequired} required missing.\n`
);
