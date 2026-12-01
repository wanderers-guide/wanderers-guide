/**
 * Pathbuilder importer stress battery.
 *
 * These tests do not try to create new characters inside Pathbuilder. They take
 * the captured party builds and push them through the importer in three ways:
 *
 *  1. Metamorphic transforms that must not change the result (rename, key
 *     reordering, unknown future fields, array order, name normalization).
 *  2. Fail-closed probes that corrupt one fact at a time (ability score, AC,
 *     identity, key ability, malformed payload) and assert that no character is
 *     created.
 *  3. Seeded fuzz mutations that assert the importer always returns the result
 *     shape, never throws out of the public entry point, and never pollutes
 *     `Object.prototype`.
 *
 * The point is not "every build imports". It is "every build either imports
 * with verified mechanics or is rejected with a specific reason, and never
 * silently creates a wrong character".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** Load one of the sanitized golden-build fixtures. */
function readFixture(slug, kind) {
  return JSON.parse(
    readFileSync(join(here, 'fixtures', `pathbuilder-matrix-${slug}-${kind}.json`), 'utf8')
  );
}

/**
 * The three real builds that currently exercise remastered ancestries,
 * Int-granted trainings, subclass prompts, and companion templates.
 *
 * `overrides` are the choices the share payload genuinely does not record
 * (base heritage / subclass prompts). They are part of the expected input, not
 * a workaround for an importer bug.
 */
const GOLDEN = {
  arsene: {
    share: readFixture('arsene', 'share'),
    derived: readFixture('arsene', 'derived'),
    overrides: { '3fd6a268-771b-49fc-93ed-9b53695d1a29:1': '29462' },
  },
  wyvie: {
    share: readFixture('wyvie', 'share'),
    derived: readFixture('wyvie', 'derived'),
    overrides: {
      '239d9483-1570-4121-8abd-9fb4197553e6:5': 'a11cc31f-cd06-4c47-adc8-32662129d845',
      '9634e28f-6bf8-4cb6-8eff-8e163365e8e5:13': '5d34efd0-5a27-4f88-a32c-7dbbe93f5ac5',
    },
  },
  conrad: {
    share: readFixture('conrad', 'share'),
    derived: readFixture('conrad', 'derived'),
    overrides: {
      // The harness content omits the custom "Custom Mixed Heritage" source;
      // use a native Goloma heritage so the rest of the build still validates.
      '3fd6a268-771b-49fc-93ed-9b53695d1a29:1': '29401',
      '15bd6e71-099f-4ca5-a284-16b14b34fb6a:1': '81',
      '686515a7-4c9c-4b89-9b6b-58dff5efd602:1': 'ce67ca4c-3f8a-41c8-9c48-abaa7893f1cd',
    },
  },
};

const clone = (value) => structuredClone(value);
const results = [];
const { importer, dispose } = await createPathbuilderHarness();

/** Deterministic PRNG so a fuzz failure can be reproduced from the seed. */
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

/**
 * Rebuild every object with its keys in a shuffled order. Arrays keep their
 * order because item order can be semantically meaningful.
 */
function shuffleObjectKeys(value, rng) {
  if (Array.isArray(value)) return value.map((entry) => shuffleObjectKeys(entry, rng));
  if (!value || typeof value !== 'object') return value;
  const keys = Object.keys(value);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  const out = {};
  for (const key of keys) out[key] = shuffleObjectKeys(value[key], rng);
  return out;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Fetch stand-in that serves the given share payload for the share endpoint. */
function shareFetch(share) {
  return async (url) => {
    if (url.includes('/app/fetch_emailed.php')) {
      return jsonResponse({ success: true, version: '121', build: JSON.stringify(share) });
    }
    throw new Error('Unexpected URL: ' + url);
  };
}

/** Fetch stand-in for malformed/failed share responses. */
function rawFetch(body) {
  return async () => jsonResponse(body);
}

/**
 * Run one import with the harness content and record which request endpoints
 * were touched. `console` output is muted so a battery of expected rejections
 * does not drown the TAP stream.
 */
async function runImport({ share, derived, overrides = {}, fetchImpl }) {
  globalThis.__wgPathbuilderTestCalls = {};
  const originalError = console.error;
  const originalInfo = console.info;
  console.error = () => {};
  console.info = () => {};
  try {
    const startedAt = Date.now();
    const outcome = await importer.importFromPathbuilderShare('1643523', {
      silent: true,
      derivedOverride: derived,
      fetchImpl: fetchImpl ?? shareFetch(share),
      selectionOverrides: overrides,
    });
    return {
      outcome,
      elapsedMs: Date.now() - startedAt,
      calls: globalThis.__wgPathbuilderTestCalls ?? {},
    };
  } finally {
    console.error = originalError;
    console.info = originalInfo;
  }
}

/**
 * Invariants that must hold for every outcome, including fuzz cases:
 * a boolean `ok`, a character only when ok, and no character creation when the
 * import is rejected (validation runs before the create request).
 */
function assertOutcomeShape(label, result) {
  const { outcome, calls } = result;
  assert.equal(typeof outcome.ok, 'boolean', `${label}: outcome.ok must be a boolean`);
  if (outcome.ok) {
    assert.ok(outcome.character, `${label}: a successful outcome must include the character`);
    assert.equal(
      calls['create-character'],
      1,
      `${label}: a successful import must create exactly one character`
    );
    assert.ok(Array.isArray(outcome.warnings), `${label}: warnings must be an array`);
  } else {
    assert.equal(typeof outcome.error, 'string', `${label}: a rejection must include an error string`);
    assert.ok(outcome.error.length > 0, `${label}: the rejection error must not be empty`);
    assert.equal(
      calls['create-character'] ?? 0,
      0,
      `${label}: fail-closed ordering must not create a character`
    );
  }
}

function record(category, label, kind, detail) {
  results.push({ category, label, kind, detail });
}

/**
 * Register a case that must import with verified mechanics. A mutation may
 * either edit the payloads in place or return replacement objects.
 */
function expectImport(category, slug, label, { mutate, verify } = {}) {
  test(`${category} | ${slug} | ${label}`, async () => {
    const base = GOLDEN[slug];
    let share = clone(base.share);
    let derived = clone(base.derived);
    const replaced = mutate?.({ share, derived });
    share = replaced?.share ?? share;
    derived = replaced?.derived ?? derived;

    const result = await runImport({ share, derived, overrides: base.overrides });
    assertOutcomeShape(`${slug}/${label}`, result);
    assert.equal(result.outcome.ok, true, `${slug}/${label}: ${result.outcome.error}`);
    verify?.(result.outcome, { share, derived });
    record(category, `${slug}/${label}`, 'imported');
  });
}

/**
 * Register a case that must be rejected before any character is created.
 * `overrides` replaces the golden build's overrides when a test deliberately
 * removes the answer to a selection prompt.
 */
function expectReject(category, slug, label, { mutate, fetchImpl, pattern, overrides } = {}) {
  test(`${category} | ${slug} | ${label}`, async () => {
    const base = GOLDEN[slug];
    let share = clone(base.share);
    let derived = clone(base.derived);
    const replaced = mutate?.({ share, derived });
    share = replaced?.share ?? share;
    derived = replaced?.derived ?? derived;

    const result = await runImport({
      share,
      derived,
      overrides: overrides ?? base.overrides,
      fetchImpl: fetchImpl ?? shareFetch(share),
    });
    assertOutcomeShape(`${slug}/${label}`, result);
    assert.equal(result.outcome.ok, false, `${slug}/${label}: expected a fail-closed rejection`);
    if (pattern) {
      assert.match(result.outcome.error, pattern, `${slug}/${label}: unexpected error`);
    }
    record(category, `${slug}/${label}`, 'rejected', result.outcome.error);
  });
}

// ---------------------------------------------------------------------------
// 1. Baselines: the captured builds must import as-is.
// ---------------------------------------------------------------------------

for (const slug of Object.keys(GOLDEN)) {
  expectImport('baseline', slug, 'captured build imports', {
    verify: (outcome, { share }) => {
      assert.equal(outcome.character.name, share.characterData.characterName);
      assert.equal(outcome.character.level, share.characterData.characterLevel);
    },
  });
}

// ---------------------------------------------------------------------------
// 2. Metamorphic transforms: mechanics must not change.
// ---------------------------------------------------------------------------

for (const slug of Object.keys(GOLDEN)) {
  expectImport('metamorphic', slug, 'renamed character', {
    mutate: ({ share, derived }) => {
      const name = `Zoë "Test" O'Brien ☾`;
      share.characterData.characterName = name;
      derived.name = name;
    },
    verify: (outcome) => {
      assert.equal(outcome.character.name, `Zoë "Test" O'Brien ☾`);
    },
  });

  expectImport('metamorphic', slug, 'object keys shuffled', {
    mutate: ({ share, derived }) => {
      const rng = mulberry32(0x5eed + slug.length);
      // Rebuild the objects instead of assigning in place: assigning an
      // existing key does not move it, so the key order would not change.
      return {
        share: shuffleObjectKeys(share, rng),
        derived: shuffleObjectKeys(derived, rng),
      };
    },
    verify: (outcome, { share }) => {
      assert.equal(outcome.character.name, share.characterData.characterName);
    },
  });

  expectImport('metamorphic', slug, 'unknown future fields', {
    mutate: ({ share, derived }) => {
      share.futureRoot = { version: 999, flags: { remasteredAgain: true } };
      share.characterData.futureData = { nested: [1, null, 'x'] };
      derived.futureField = { anything: [true, 2] };
    },
  });

  expectImport('metamorphic', slug, 'array order reversed', {
    mutate: ({ share }) => {
      const reorderable = [
        'listPlayerEquipment',
        'listPlayerWeapons',
        'listLanguages',
        'listOptInBooks',
        'listDisabledRulebooks',
        'listRituals',
        'listPlayerFormula',
      ];
      for (const key of reorderable) {
        if (Array.isArray(share.characterData[key])) {
          share.characterData[key] = [...share.characterData[key]].reverse();
        }
      }
    },
  });
}

expectImport('metamorphic', 'arsene', 'name identity ignores case and padding', {
  mutate: ({ share, derived }) => {
    share.characterData.characterName = '  matrix arsene  ';
    derived.name = 'MATRIX ARSENE';
  },
  verify: (outcome) => {
    assert.equal(outcome.character.name.trim().toLowerCase(), 'matrix arsene');
  },
});

test('metamorphic | arsene | repeated import is deterministic', async () => {
  const base = GOLDEN.arsene;
  const first = await runImport({
    share: clone(base.share),
    derived: clone(base.derived),
    overrides: base.overrides,
  });
  const second = await runImport({
    share: clone(base.share),
    derived: clone(base.derived),
    overrides: base.overrides,
  });
  assertOutcomeShape('arsene/determinism/first', first);
  assertOutcomeShape('arsene/determinism/second', second);
  assert.equal(first.outcome.ok, true, first.outcome.error);
  assert.equal(second.outcome.ok, true, second.outcome.error);

  const project = (outcome) => ({
    name: outcome.character.name,
    level: outcome.character.level,
    feats: outcome.resolved.feats.map((feat) => `${feat.level}:${feat.name}`),
    companions: (outcome.character.companions?.list ?? []).map((companion) => companion.name),
  });
  assert.deepEqual(project(second.outcome), project(first.outcome));
  record('metamorphic', 'arsene/determinism', 'imported');
});

// ---------------------------------------------------------------------------
// 3. Tolerant omissions: optional data may be missing without blocking.
// ---------------------------------------------------------------------------

expectImport('tolerant', 'conrad', 'share without pets imports without companions', {
  mutate: ({ share }) => {
    delete share.characterData.hashMapPetData;
  },
  verify: (outcome) => {
    assert.equal(outcome.character.companions?.list?.length ?? 0, 0);
  },
});

expectImport('tolerant', 'arsene', 'share without shield', {
  mutate: ({ share }) => {
    delete share.characterData.playerShieldNew;
  },
});

// ---------------------------------------------------------------------------
// 4. Fail-closed probes: one corrupted fact at a time must block creation.
// ---------------------------------------------------------------------------

expectReject('fail-closed', 'arsene', 'ability score mismatch', {
  mutate: ({ derived }) => {
    derived.abilities.str += 2;
  },
  pattern: /ability str/i,
});

expectReject('fail-closed', 'arsene', 'AC total mismatch', {
  mutate: ({ derived }) => {
    derived.acTotal.acTotal += 1;
  },
  pattern: /AC mismatch/i,
});

expectReject('fail-closed', 'arsene', 'AC item component mismatch', {
  mutate: ({ derived }) => {
    derived.acTotal.acItemBonus += 1;
  },
  pattern: /AC item/i,
});

expectReject('fail-closed', 'arsene', 'share/export name mismatch', {
  mutate: ({ derived }) => {
    derived.name = 'Someone Else';
  },
  pattern: /mismatch for name/i,
});

expectReject('fail-closed', 'arsene', 'share/export class mismatch', {
  mutate: ({ share }) => {
    share.characterData.className = 'Cleric';
  },
  pattern: /mismatch for class/i,
});

expectReject('fail-closed', 'arsene', 'share/export level mismatch', {
  mutate: ({ derived }) => {
    derived.level += 1;
  },
  pattern: /mismatch for level/i,
});

expectReject('fail-closed', 'arsene', 'share/export ancestry mismatch', {
  mutate: ({ share }) => {
    share.characterData.ancestry = 'Elf';
  },
  pattern: /mismatch for ancestry/i,
});

expectReject('fail-closed', 'arsene', 'unsupported key ability token', {
  mutate: ({ share, derived }) => {
    share.characterData.keyability = 'luck';
    derived.keyability = 'luck';
  },
  pattern: /key ability/i,
});

expectReject('fail-closed', 'conrad', 'homebrew heritage absent from WG', {
  mutate: ({ share, derived }) => {
    // Conrad's heritage is a custom pack that is not part of the harness
    // content. Remove the recorded choice and the answer override so the
    // importer must ask for a heritage instead of guessing one.
    delete share.characterData.hashMapFeatSelections['Heritage Feat'];
    delete derived.heritage;
  },
  overrides: {
    '15bd6e71-099f-4ca5-a284-16b14b34fb6a:1': '81',
    '686515a7-4c9c-4b89-9b6b-58dff5efd602:1': 'ce67ca4c-3f8a-41c8-9c48-abaa7893f1cd',
  },
  pattern: /heritage/i,
});

expectReject('fail-closed', 'wyvie', 'heritage missing from both payloads', {
  mutate: ({ share, derived }) => {
    delete share.characterData.hashMapFeatSelections['Heritage Feat'];
    delete derived.heritage;
  },
  pattern: /heritage/i,
});

expectReject('fail-closed', 'wyvie', 'missing languages requires a language choice', {
  mutate: ({ share }) => {
    delete share.characterData.listLanguages;
  },
  pattern: /language/i,
});

expectReject('fail-closed', 'arsene', 'share endpoint reports failure', {
  fetchImpl: rawFetch({ success: false, error: 'Build not found.' }),
  pattern: /not found|could not be retrieved/i,
});

expectReject('fail-closed', 'arsene', 'share payload is not valid JSON', {
  fetchImpl: rawFetch({ success: true, version: '121', build: '{' }),
  pattern: /JSON|parse|could not/i,
});

expectReject('fail-closed', 'arsene', 'share payload has no build field', {
  fetchImpl: rawFetch({ success: true, version: '121' }),
  pattern: /build|could not/i,
});

test('fail-closed | arsene | prototype-shaped payload cannot pollute Object.prototype', async () => {
  const base = GOLDEN.arsene;
  const share = clone(base.share);
  // JSON.parse creates an own "__proto__" property; define it the same way so
  // this probe exercises the real payload shape instead of the setter.
  Object.defineProperty(share.characterData, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true,
    writable: true,
  });

  const result = await runImport({
    share,
    derived: clone(base.derived),
    overrides: base.overrides,
  });
  assertOutcomeShape('arsene/prototype', result);
  assert.equal({}.polluted, undefined, 'Object.prototype must not gain polluted');
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype must stay clean');
  record('fail-closed', 'arsene/prototype-shaped payload', result.outcome.ok ? 'imported' : 'rejected');
});

// ---------------------------------------------------------------------------
// 5. Seeded fuzz: mutate real payloads and require the public contract to hold.
// ---------------------------------------------------------------------------

const FUZZ_MUTATORS = [
  /** Delete a random character field. */
  (cd, rng) => {
    const key = pick(rng, Object.keys(cd));
    delete cd[key];
  },
  /** Replace a field with null. */
  (cd, rng) => {
    cd[pick(rng, Object.keys(cd))] = null;
  },
  /** Replace a field with a long hostile string. */
  (cd, rng) => {
    cd[pick(rng, Object.keys(cd))] = '💥'.repeat(200);
  },
  /** Replace a field with a negative number. */
  (cd, rng) => {
    cd[pick(rng, Object.keys(cd))] = -1;
  },
  /** Replace a field with an empty array. */
  (cd, rng) => {
    cd[pick(rng, Object.keys(cd))] = [];
  },
  /** Replace a field with an empty object. */
  (cd, rng) => {
    cd[pick(rng, Object.keys(cd))] = {};
  },
  /** Add a future field with nested data. */
  (cd) => {
    cd.unknownFutureField = { nested: [1, null, 'x'] };
  },
];

for (const slug of Object.keys(GOLDEN)) {
  for (let index = 0; index < 8; index++) {
    const mutatorIndex = index % FUZZ_MUTATORS.length;
    const seed = 0xf00d + index * 31 + slug.length;
    test(
      `fuzz | ${slug} | mutation ${index + 1}`,
      { timeout: 30000 },
      async () => {
        const base = GOLDEN[slug];
        const share = clone(base.share);
        const derived = clone(base.derived);
        const rng = mulberry32(seed);
        FUZZ_MUTATORS[mutatorIndex](share.characterData, rng);
        if (index % 3 === 2) {
          // Occasionally corrupt the oracle too, so validation paths are fuzzed.
          derived.abilities = { ...derived.abilities, str: 'not-a-number' };
        }

        let result;
        try {
          result = await runImport({
            share,
            derived,
            overrides: base.overrides,
            fetchImpl: shareFetch(share),
          });
        } catch (error) {
          record('fuzz', `${slug}/mutation-${index + 1}`, 'crashed', String(error));
          throw error;
        }

        assertOutcomeShape(`${slug}/fuzz-${index + 1}`, result);
        assert.ok(
          result.elapsedMs < 30000,
          `${slug}/fuzz-${index + 1}: import took ${result.elapsedMs}ms`
        );
        assert.equal({}.polluted, undefined);
        record(
          'fuzz',
          `${slug}/mutation-${index + 1}`,
          result.outcome.ok ? 'imported' : 'rejected',
          result.outcome.ok ? undefined : result.outcome.error
        );
      }
    );
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

after(async () => {
  const total = results.length;
  const kinds = results.reduce((acc, entry) => {
    acc[entry.kind] = (acc[entry.kind] ?? 0) + 1;
    return acc;
  }, {});
  const categories = results.reduce((acc, entry) => {
    acc[entry.category] ??= {};
    acc[entry.category][entry.kind] = (acc[entry.category][entry.kind] ?? 0) + 1;
    return acc;
  }, {});

  console.log('\nPathbuilder stress battery');
  console.log(
    `  cases: ${total} | imported: ${kinds.imported ?? 0} | rejected: ${kinds.rejected ?? 0} | crashed: ${kinds.crashed ?? 0}`
  );
  for (const [category, counts] of Object.entries(categories)) {
    const summary = Object.entries(counts)
      .map(([kind, count]) => `${kind} ${count}`)
      .join(', ');
    console.log(`  ${category}: ${summary}`);
  }

  const reasons = new Map();
  for (const entry of results) {
    if (entry.kind !== 'rejected' || !entry.detail) continue;
    const reason = entry.detail.slice(0, 72);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  if (reasons.size > 0) {
    console.log('  rejection reasons:');
    for (const [reason, count] of [...reasons].slice(0, 8)) {
      console.log(`    ${count}x ${reason}`);
    }
  }

  await dispose();
});
