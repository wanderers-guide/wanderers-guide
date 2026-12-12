/**
 * Regression: the share payload's `hashMapKnownSpellsByCaster` is the caster's
 * full known spellbook. It is separate from `hashMapPlayerSpells` (prepared /
 * slot entries), so a spellcaster's known-but-unprepared spells used to be
 * dropped entirely. Import build 900001 and assert the known-only spells reach
 * the produced character while the prepared spells stay intact.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness, PATHBUILDER_SOURCE_IDS } from './pathbuilder-harness.mjs';
import { readContentRows } from './operation-test-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-versatile-heritage-900001.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-versatile-heritage-900001-derived.json'), 'utf8')
);

assert.equal(share.build_id, '900001');
assert.equal(derived.success, true);

const characterData = share.build.characterData;
const knownByCaster = characterData.hashMapKnownSpellsByCaster ?? {};
const knownNames = Object.values(knownByCaster).flat();
const playerEntries = Object.values(characterData.hashMapPlayerSpells ?? {});
const playerCount = Object.keys(characterData.hashMapPlayerSpells ?? {}).length;
const playerNames = new Set(
  playerEntries.map((entry) => String(entry.spellName ?? '').trim().toLowerCase())
);
const knownOnlyNames = [...new Set(knownNames)].filter(
  (name) => !playerNames.has(name.trim().toLowerCase())
);

assert.ok(knownNames.length > 0, 'fixture must carry a known-spell list');
assert.ok(
  knownOnlyNames.length > 0,
  'fixture must carry at least one spell that is known but not in hashMapPlayerSpells'
);

const { importer, dispose } = await createPathbuilderHarness();

const fetchImpl = async (url) => {
  if (url.includes('fetch_emailed.php')) {
    return new Response(
      JSON.stringify({
        success: true,
        version: share.format_version,
        build: JSON.stringify(share.build),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }
  if (url.includes('/json.php')) {
    return new Response(JSON.stringify(derived), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  throw new Error('Unexpected URL: ' + url);
};

try {
  const outcome = await importer.importFromPathbuilderShare('900001', {
    silent: true,
    fetchImpl,
    derivedBuildId: '900001',
  });
  assert.equal(outcome.ok, true, outcome.error ?? 'import failed the 1:1 parity validation');

  // The resolved build must retain the known-only names as known provenance.
  const resolvedKnown = new Set(
    outcome.resolved.spells
      .filter((spell) => spell.provenance === 'known')
      .map((spell) => spell.name.trim().toLowerCase())
  );
  for (const name of knownOnlyNames) {
    assert.ok(
      resolvedKnown.has(name.trim().toLowerCase()),
      `known-only spell "${name}" missing from the resolved build`
    );
  }

  // The produced character stores spell ids, so map names through the same
  // content catalog the importer used.
  const spellRows = (await readContentRows([{ table: 'spell', sourceIds: PATHBUILDER_SOURCE_IDS }]))
    .filter(({ table }) => table === 'spell')
    .map(({ row }) => row);
  const idByName = new Map(spellRows.map((row) => [String(row.name).trim().toLowerCase(), row.id]));

  const list = outcome.character.spells.list;
  for (const name of knownOnlyNames) {
    const id = idByName.get(name.trim().toLowerCase());
    assert.ok(id !== undefined, `known-only spell "${name}" is not in the test content catalog`);
    assert.ok(
      list.some((entry) => entry.spell_id === id),
      `known-only spell "${name}" did not reach character.spells.list`
    );
  }

  // Known spells are added on top of the prepared list, never replacing it.
  assert.ok(
    list.length > playerCount,
    `character.spells.list (${list.length}) must exceed the player-spell count (${playerCount})`
  );

  // A prepared heightened copy must not be collapsed into the known base entry.
  const rankOf = (spell) => {
    if (typeof spell.rank === 'number') return spell.rank;
    const prepared = /^.+?&(\d+)&\d+$/.exec(spell.rawKey);
    return prepared ? Number(prepared[1]) : undefined;
  };
  const ranksByName = new Map();
  for (const spell of outcome.resolved.spells) {
    const rank = rankOf(spell);
    if (rank === undefined) continue;
    const key = spell.name.trim().toLowerCase();
    const ranks = ranksByName.get(key) ?? new Set();
    ranks.add(rank);
    ranksByName.set(key, ranks);
  }
  assert.ok(
    [...ranksByName.values()].some((ranks) => ranks.size > 1),
    'a known spell and its heightened prepared copy must remain separate entries'
  );

  console.log('player spells =>', playerCount);
  console.log('resolved spells =>', outcome.resolved.spells.length);
  console.log('character.spells.list =>', list.length);
  console.log('known-only spells =>', knownOnlyNames.length);
  console.log('KNOWN_SPELLS_OK=true');
} finally {
  await dispose();
}
