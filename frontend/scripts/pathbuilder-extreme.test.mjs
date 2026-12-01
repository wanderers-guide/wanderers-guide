/**
 * Extreme Pathbuilder import battery.
 *
 * The first group replays real boundary builds captured from Pathbuilder:
 * level 1, level 20, and high-level payloads whose planned selections are not
 * actually present at the current level. The second group corrupts one
 * structural or mechanical fact at a time and requires the importer to either
 * import safely or fail closed with a specific reason.
 *
 * Run with `npm run test:pathbuilder-extreme`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (name) => JSON.parse(readFileSync(join(here, 'fixtures', name), 'utf8'));
const clone = (value) => structuredClone(value);

const EXTREMES = read('pathbuilder-generated-extremes.json');
const ARSENE = {
  share: read('pathbuilder-matrix-arsene-share.json'),
  derived: read('pathbuilder-matrix-arsene-derived.json'),
  overrides: { '3fd6a268-771b-49fc-93ed-9b53695d1a29:1': '29462' },
};
const CONRAD = {
  share: read('pathbuilder-matrix-conrad-share.json'),
  derived: read('pathbuilder-matrix-conrad-derived.json'),
  overrides: {
    '3fd6a268-771b-49fc-93ed-9b53695d1a29:1': '29401',
    '15bd6e71-099f-4ca5-a284-16b14b34fb6a:1': '81',
    '686515a7-4c9c-4b89-9b6b-58dff5efd602:1': 'ce67ca4c-3f8a-41c8-9c48-abaa7893f1cd',
  },
};
const OVERRIDES = {
  arsene: ARSENE.overrides,
  wyvie: {
    '239d9483-1570-4121-8abd-9fb4197553e6:5': 'a11cc31f-cd06-4c47-adc8-32662129d845',
    '9634e28f-6bf8-4cb6-8eff-8e163365e8e5:13': '5d34efd0-5a27-4f88-a32c-7dbbe93f5ac5',
  },
  conrad: CONRAD.overrides,
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const { importer, dispose } = await createPathbuilderHarness();
after(async () => {
  await dispose();
});

async function runImport({ share, derived, overrides }) {
  return importer.importFromPathbuilderShare('1643523', {
    silent: true,
    derivedOverride: derived,
    fetchImpl: async () =>
      jsonResponse({ success: true, version: '121', build: JSON.stringify(share) }),
    selectionOverrides: overrides,
  });
}

for (const variant of EXTREMES) {
  test(`extreme | ${variant.id}`, async () => {
    const outcome = await runImport({
      share: variant.share,
      derived: variant.derived,
      overrides: OVERRIDES[variant.base] ?? {},
    });
    if (variant.expect === 'import') {
      assert.equal(outcome.ok, true, `${variant.id}: ${outcome.error}`);
      assert.equal(outcome.character.name, variant.share.characterData.characterName);
      return;
    }
    assert.equal(outcome.ok, false, `${variant.id}: expected fail-closed rejection`);
    assert.match(outcome.error, new RegExp(variant.pattern, 'i'), `${variant.id}: ${outcome.error}`);
  });
}

/** Register a synthetic probe against one of the golden bases. */
function probe(label, base, mutate, expectation, pattern) {
  test(`extreme | synthetic | ${label}`, async () => {
    const share = clone(base.share);
    const derived = clone(base.derived);
    mutate({ share, derived });
    const outcome = await runImport({ share, derived, overrides: base.overrides });

    assert.equal(typeof outcome.ok, 'boolean');
    if (expectation === 'reject') {
      assert.equal(outcome.ok, false, `${label}: expected a rejection`);
      assert.ok(outcome.error.length > 0, `${label}: rejection must carry a reason`);
      if (pattern) assert.match(outcome.error, pattern, `${label}: ${outcome.error}`);
      return;
    }
    if (outcome.ok) {
      assert.ok(outcome.character, `${label}: success must include a character`);
    } else {
      assert.ok(outcome.error.length > 0, `${label}: rejection must carry a reason`);
    }
  });
}

probe(
  '10k unicode name',
  ARSENE,
  ({ share, derived }) => {
    const name = 'Ω ' + 'Zoë ☾ 漢字 👩‍🚀 '.repeat(500);
    share.characterData.characterName = name;
    derived.name = name;
  },
  'either'
);

probe(
  'huge unknown nested payload',
  ARSENE,
  ({ share, derived }) => {
    share.characterData.futureExtreme = {
      nested: Array.from({ length: 2000 }, (_, index) => ({ index, value: 'x'.repeat(32) })),
    };
    derived.futureExtreme = { deep: { deeper: { deepest: [1, 2, 3, null, true] } } };
  },
  'either'
);

probe(
  'level 0',
  ARSENE,
  ({ share, derived }) => {
    share.characterData.characterLevel = 0;
    derived.level = 0;
  },
  'reject',
  /level/i
);

probe(
  'level 999',
  ARSENE,
  ({ share, derived }) => {
    share.characterData.characterLevel = 999;
    derived.level = 999;
  },
  'reject',
  /level/i
);

probe(
  'empty character name',
  ARSENE,
  ({ share, derived }) => {
    share.characterData.characterName = '';
    derived.name = '';
  },
  'reject',
  /name/i
);

probe(
  'AC total 999',
  ARSENE,
  ({ derived }) => {
    derived.acTotal.acTotal = 999;
  },
  'reject',
  /AC/i
);

probe(
  'ability strength 100',
  ARSENE,
  ({ derived }) => {
    derived.abilities.str = 100;
  },
  'reject',
  /ability str/i
);

probe(
  'proficiency rank 99',
  ARSENE,
  ({ derived }) => {
    derived.proficiencies.acrobatics = 99;
  },
  'reject',
  /proficiency/i
);

probe(
  'negative speed',
  ARSENE,
  ({ derived }) => {
    derived.attributes.speed = -1;
  },
  'reject',
  /speed/i
);

probe(
  'missing AC block',
  ARSENE,
  ({ derived }) => {
    delete derived.acTotal;
  },
  'reject',
  /AC/i
);

probe(
  'duplicate eidolon',
  CONRAD,
  ({ share }) => {
    const pets = share.characterData.hashMapPetData ?? {};
    const eidolon = pets.petEidolon;
    if (eidolon) pets.petEidolonDuplicate = clone(eidolon);
  },
  'either'
);

probe(
  'unsupported pet type',
  CONRAD,
  ({ share }) => {
    const pets = share.characterData.hashMapPetData ?? {};
    const first = Object.keys(pets)[0];
    if (first) pets[first].petType = 999;
  },
  'either'
);

probe(
  'companion planned above level',
  CONRAD,
  ({ share }) => {
    const pets = share.characterData.hashMapPetData ?? {};
    const first = Object.keys(pets)[0];
    if (first) pets[first].specificGainedLevel = 99;
  },
  'either'
);
