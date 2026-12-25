#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const migrationsDir = path.resolve(process.cwd(), 'migrations');
const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

if (files.length === 0) {
  console.error('ERROR: No migration files found in migrations/');
  process.exit(1);
}

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');

for (const file of files) {
  const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
  try {
    db.exec(sql);
  } catch (err) {
    console.error(`ERROR applying migration ${file}:`, err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

const fkErrors = db.prepare('PRAGMA foreign_key_check').all();
if (fkErrors.length > 0) {
  console.error('ERROR: PRAGMA foreign_key_check failed:', fkErrors);
  process.exit(1);
}

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((r) => String(r.name));

const missingPk = [];
const missingFkIndex = [];
const duplicateIndexes = [];

for (const table of tables) {
  if (table.includes('_fts')) continue;

  const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
  if (!cols.some((c) => Number(c.pk) > 0)) {
    missingPk.push(table);
  }

  const indexes = db.prepare(`PRAGMA index_list("${table}")`).all();
  const seenSignatures = new Map();
  for (const ix of indexes) {
    const ixCols = db
      .prepare(`PRAGMA index_info("${ix.name}")`)
      .all()
      .map((c) => String(c.name))
      .join(',');
    const sig = `${ixCols}|u=${ix.unique}|p=${ix.partial}`;
    if (seenSignatures.has(sig)) {
      duplicateIndexes.push({ table, a: seenSignatures.get(sig), b: ix.name, sig });
    } else {
      seenSignatures.set(sig, ix.name);
    }
  }

  const fks = db.prepare(`PRAGMA foreign_key_list("${table}")`).all();
  for (const fk of fks) {
    const targetCols = db
      .prepare(`PRAGMA table_info("${fk.table}")`)
      .all()
      .map((c) => String(c.name));
    if (!targetCols.includes(String(fk.to))) {
      console.error(`ERROR: Broken FK ${table}.${fk.from} -> ${fk.table}.${fk.to}`);
      process.exit(1);
    }
    const isIndexed = indexes.some((ix) => {
      const ixInfo = db.prepare(`PRAGMA index_info("${ix.name}")`).all();
      return ixInfo[0]?.name === fk.from;
    });
    if (!isIndexed) {
      missingFkIndex.push(`${table}.${fk.from} -> ${fk.table}.${fk.to}`);
    }
  }
}

if (!tables.includes('audit_logs')) {
  console.error('ERROR: audit_logs table missing from migrations');
  process.exit(1);
}

if (missingPk.length > 0 || missingFkIndex.length > 0 || duplicateIndexes.length > 0) {
  console.error('DB Integrity Check FAILED:');
  if (missingPk.length > 0) console.error('  Missing PK:', missingPk);
  if (missingFkIndex.length > 0) console.error('  Missing FK index:', missingFkIndex);
  if (duplicateIndexes.length > 0) console.error('  Duplicate indexes:', duplicateIndexes);
  process.exit(1);
}

console.log(
  `DB Integrity Check OK — ${files.length} migrations, ${tables.length} tables, 0 missing PK, 0 missing FK index, 0 duplicate indexes.`,
);
