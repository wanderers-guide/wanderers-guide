/**
 * Regression: feat-granted spell selectors (Otherworldly Magic) must pick the
 * spell recorded in the share. The derived caster index can point at another
 * spellcasting entry, so the raw Pathbuilder key prefix is checked too.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-spell-selection-1596159.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-spell-selection-1596159-derived.json'), 'utf8')
);

assert.equal(share.build_id, '1596159');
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

try {
  const preflight = await importer.preflightPathbuilderImport('1596159', {
    fetchImpl,
    derivedBuildId: '1596159',
  });
  assert.equal(preflight.status, 'ready', preflight.error ?? 'preflight did not reach ready');

  const outcome = await importer.importFromPathbuilderShare('1596159', {
    silent: true,
    fetchImpl,
    derivedBuildId: '1596159',
  });
  assert.equal(outcome.ok, true, outcome.error ?? 'import failed the 1:1 validation');
  console.log('SPELL_SELECTION_OK=true');
} finally {
  await dispose();
}
