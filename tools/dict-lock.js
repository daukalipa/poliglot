#!/usr/bin/env node
// Lock-файл выпущенных id встроенного словаря: tests/fixtures/dict-ids.json = {ids: [], retired: []}.
// Дописывает в конец ids новые id из js/data/*.js (deck.allBuiltinIds), ничего не удаляет и не переставляет.
// Намеренно убранное из словаря слово вносится вручную в retired.
// require() — только экспорт mergeLock; файл пишется лишь при прямом запуске.
'use strict';

const LEVEL_FILES = ['a1', 'a2', 'b1', 'b2', 'c1'];

// mergeLock(lock, ids) → {lock, added}: новые id (нет ни в ids, ни в retired) дописываются в конец ids
function mergeLock(lock, ids) {
  const src = lock && typeof lock === 'object' ? lock : {};
  const out = {
    ids: Array.isArray(src.ids) ? src.ids.slice() : [],
    retired: Array.isArray(src.retired) ? src.retired.slice() : []
  };
  const known = new Set(out.ids.concat(out.retired));
  const added = [];
  for (const id of ids) {
    if (known.has(id)) continue;
    known.add(id);
    out.ids.push(id);
    added.push(id);
  }
  return { lock: out, added: added };
}

function main() {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const deck = require(path.join(root, 'js', 'lib', 'deck.js'));
  const data = {};
  for (const f of LEVEL_FILES) {
    const d = require(path.join(root, 'js', 'data', f + '.js'));
    data[d.level] = d;
  }
  const lockPath = path.join(root, 'tests', 'fixtures', 'dict-ids.json');
  const lock = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : { ids: [], retired: [] };
  const r = mergeLock(lock, deck.allBuiltinIds(data));
  fs.writeFileSync(lockPath, JSON.stringify(r.lock, null, 2) + '\n');
  process.stdout.write('dict-ids.json: добавлено ' + r.added.length + ', всего ids ' + r.lock.ids.length +
    ', retired ' + r.lock.retired.length + '\n');
}

module.exports = { mergeLock: mergeLock };

if (require.main === module) main();
