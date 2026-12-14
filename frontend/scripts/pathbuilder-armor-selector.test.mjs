/**
 * Regression: when the share records the equipped armor as an unresolved UUID,
 * WG must not guess (or reconstruct a mismatching chassis). The wizard offers a
 * manual armor choice and the selected armor closes the AC gap before import.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-armor-selector-1606885.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-armor-selector-1606885-derived.json'), 'utf8')
);

assert.equal(share.build_id, '1606885');
assert.equal(derived.success, true);
assert.equal(derived.build.name, share.build.characterData.characterName);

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

const chooseOperation = (selection) => {
  if (/deific weapon/i.test(selection.title)) {
    return selection.options.find((option) => /Dagger/i.test(option.label)) ?? selection.options[0];
  }
  if (/damage type/i.test(selection.title)) {
    return selection.options.find((option) => /Piercing/i.test(option.label)) ?? selection.options[0];
  }
  return selection.options[0];
};

try {
  const overrides = {};
  let armorPrompt = null;
  for (let index = 0; index < 15; index++) {
    const preflight = await importer.preflightPathbuilderImport('1606885', {
      fetchImpl,
      derivedBuildId: '1606885',
      selectionOverrides: overrides,
    });
    if (preflight.status !== 'selection-required') break;
    if (/select the armor/i.test(preflight.selection.title)) {
      armorPrompt = preflight.selection;
      break;
    }
    const choice = chooseOperation(preflight.selection);
    overrides[preflight.selection.key] = choice.value;
  }

  assert.ok(armorPrompt, 'the unresolved armor must surface a manual armor prompt');
  assert.ok(armorPrompt.options.length > 0, 'the armor prompt must offer content armors');
  const armor = armorPrompt.options.find((option) => option.value === "Explorer's Clothing");
  assert.ok(armor, "Explorer's Clothing must be offered");

  const selected = { ...overrides, armor: armor.value };
  const ready = await importer.preflightPathbuilderImport('1606885', {
    fetchImpl,
    derivedBuildId: '1606885',
    selectionOverrides: selected,
  });
  assert.equal(ready.status, 'ready');
  assert.equal(
    ready.snapshot?.current?.acTotal,
    ready.snapshot?.target?.ac?.total,
    'the selected armor must close the AC gap'
  );

  const result = await importer.importFromPathbuilderShare('1606885', {
    fetchImpl,
    derivedBuildId: '1606885',
    selectionOverrides: selected,
  });
  assert.equal(result.ok, true, result.error ?? 'import failed');

  const names = (result.character?.inventory?.items ?? []).map((entry) => entry.item?.name);
  assert.equal(names.filter((name) => name === 'Javelin').length, 4);
  assert.ok(names.includes('Crimson Blade'), 'custom weapon must be preserved');
  assert.ok(names.includes("Explorer's Clothing"), 'selected armor must be equipped');
  assert.equal(result.character?.details?.info?.alignment, 'N');

  const backpack = (result.character?.inventory?.items ?? []).find(
    (entry) => entry.item?.name === 'Backpack'
  );
  assert.ok(backpack, 'the Backpack container must be imported');
  const contents = (backpack.container_contents ?? []).map((entry) => entry.item?.name);
  assert.ok(
    contents.some((name) => /^Chalk/i.test(name ?? '')),
    'backpack contents must be imported'
  );
  assert.equal(
    contents.filter((name) => /^Chalk/i.test(name ?? '')).length,
    10,
    'Chalk x10 must be preserved'
  );
  assert.equal(
    contents.filter((name) => /^Rations/i.test(name ?? '')).length,
    2,
    'Rations x2 must be preserved'
  );

  console.log('ARMOR_SELECTOR_OK=true');
} finally {
  await dispose();
}
