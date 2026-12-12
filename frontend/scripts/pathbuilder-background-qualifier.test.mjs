/**
 * Regression: Pathbuilder qualifies some backgrounds with the chosen variant
 * ("Squire (Warfare)", "Scholar (Arcana)"), while WG stores the base background.
 * The importer must retry without the trailing parenthetical.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-background-qualifier-1596129.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(
    join(here, 'fixtures', 'pathbuilder-background-qualifier-1596129-derived.json'),
    'utf8'
  )
);

assert.equal(share.build_id, '1596129');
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
  const preflight = await importer.preflightPathbuilderImport('1596129', {
    fetchImpl,
    derivedBuildId: '1596129',
  });
  const error = preflight.status === 'error' ? preflight.error ?? '' : '';
  assert.doesNotMatch(error, /no background matching|Squire \(Warfare\)/i);
  console.log('preflight =>', JSON.stringify({ status: preflight.status, error: preflight.error ?? null }));
  console.log('BACKGROUND_QUALIFIER_OK=true');
} finally {
  await dispose();
}
