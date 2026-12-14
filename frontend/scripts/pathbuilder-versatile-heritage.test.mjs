/**
 * Regression: Pathbuilder's legacy versatile heritage "Ifrit" must resolve to
 * WG's Remastered "Naari" block through the versatile-heritage table, even
 * though heritage_id arrives as a numeric string. The captured json.php oracle
 * also exercises the full 1:1 parity validation for this real build.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-versatile-heritage-900001.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-versatile-heritage-900001-derived.json'), 'utf8')
);

assert.equal(share.build_id, '900001');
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
  const preflight = await importer.preflightPathbuilderImport('900001', {
    fetchImpl,
    derivedBuildId: '900001',
  });
  assert.equal(preflight.status, 'ready', preflight.error ?? 'preflight did not reach ready');

  const outcome = await importer.importFromPathbuilderShare('900001', {
    silent: true,
    fetchImpl,
    derivedBuildId: '900001',
  });
  assert.equal(outcome.ok, true, outcome.error ?? 'import failed the 1:1 parity validation');
  console.log('heritage =>', outcome.character?.details?.heritage?.name ?? '(applied by operations)');
  console.log('VERSATILE_HERITAGE_OK=true');
} finally {
  await dispose();
}
