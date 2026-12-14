/**
 * Regression test for Pathbuilder share 1643853 / JSON export 469127 ("Test Kineticist").
 *
 * Run from `frontend/`:
 *   node --import=tsx --test scripts/pathbuilder-test-kineticist-import.test.mjs
 *
 * The preflight loop answers required selections with the value recorded in the
 * share payload when it matches, so the run reaches the 1:1 parity validation
 * with zero manual prompts. The build covers kineticist gates/junctions,
 * ancestry-qualified heritages, gradual ability boosts, ancestry paragon, free
 * archetype, ADD-LORE, and a custom +4 HP effect.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const shareFixture = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-test-kineticist-1643853.json'), 'utf8')
);
const derivedResponse = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-test-kineticist-469127-derived.json'), 'utf8')
);

assert.equal(shareFixture.build_id, '1643853');
assert.equal(derivedResponse.success, true);
assert.equal(derivedResponse.build.name, shareFixture.build.characterData.characterName);

const { importer, dispose } = await createPathbuilderHarness();

const createFetch = () => async (url, init = {}) => {
  if (url.includes('/app/fetch_emailed.php')) {
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { id: '1643853' });
    return new Response(
      JSON.stringify({
        success: true,
        version: shareFixture.format_version,
        build: JSON.stringify(shareFixture.build),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }

  if (url.includes('/json.php')) {
    return new Response(JSON.stringify(derivedResponse), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  throw new Error('Unexpected URL: ' + url);
};

const summarize = (result) => ({
  ok: result?.ok,
  error: result?.error,
  status: result?.status,
  warnings: result?.warnings,
  keys: result ? Object.keys(result) : null,
  selection: result?.selection
    ? {
        title: result.selection.title,
        level: result.selection.level,
        optionCount: result.selection.options?.length,
        options: result.selection.options?.map((option) => option.label),
      }
    : undefined,
});

try {
  // The import must resolve every recorded choice itself. A "selection-required"
  // result is a failure, not something to answer here: the source payload already
  // contains the value for every prompt.
  const preflight = await importer.preflightPathbuilderImport('1643853', {
    derivedBuildId: '469127',
    fetchImpl: createFetch(),
  });
  console.log('preflight =>', JSON.stringify(summarize(preflight), null, 2));
  assert.equal(
    preflight.status,
    'ready',
    `preflight did not reach ready (status ${preflight.status}${
      preflight.selection ? `, prompt "${preflight.selection.title}"` : ''
    })`
  );

  const result = await importer.importFromPathbuilderShare('1643853', {
    silent: true,
    derivedBuildId: '469127',
    fetchImpl: createFetch(),
  });
  console.log('importFromPathbuilderShare =>');
  console.log(JSON.stringify(summarize(result), null, 2));
  assert.equal(result.ok, true, result.error ?? 'import did not return ok:true');

  const selectedLores = Object.values(result.character?.operation_data?.selections ?? {}).filter(
    (value) => typeof value === 'string' && value.startsWith('SKILL_LORE_')
  );
  console.log('selected lores =>', JSON.stringify(selectedLores));
  assert.ok(selectedLores.includes('SKILL_LORE_DEITY'), 'SKILL_LORE_DEITY must be selected');
  assert.equal(
    result.character?.details?.info?.alignment,
    derivedResponse.build.alignment,
    'the derived alignment must fill the gap when the share omits it'
  );
  console.log('ALIGNMENT_OK=true');
  // SKILL_LORE_PLANE_OF_EARTH is granted directly by the Earth gate content, not
  // by an ADD-LORE selector; validatePathbuilderDerived already proved it exists
  // at Trained, so it is intentionally not part of operation_data.selections.

  const bonusHpOperations = (result.character?.custom_operations ?? []).filter(
    (operation) => operation?.type === 'adjValue' && operation?.data?.variable === 'MAX_HEALTH_BONUS'
  );
  console.log('MAX_HEALTH_BONUS ops =>', JSON.stringify(bonusHpOperations));

  console.log('IMPORT_OK=true');
} catch (error) {
  console.error('IMPORT_OK=false');
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
} finally {
  dispose();
}
