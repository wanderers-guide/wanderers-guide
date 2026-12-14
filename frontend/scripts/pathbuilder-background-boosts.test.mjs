/**
 * Regression: when a share omits backgroundBoostLimitedSelection but records a
 * free boost (Conscript + Dexterity), the derived backgroundBoosts supply the
 * fixed ability. The fixed selector must see the fixed boost first; otherwise it
 * rejects Dexterity and the import fails before parity.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-background-boosts-1596130.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-background-boosts-1596130-derived.json'), 'utf8')
);

assert.equal(share.build_id, '1596130');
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
  const preflight = await importer.preflightPathbuilderImport('1596130', {
    fetchImpl,
    derivedBuildId: '1596130',
  });
  const error = preflight.status === 'error' ? preflight.error ?? '' : '';
  assert.doesNotMatch(
    error,
    /no legal option matching "Dexterity"|getBackgroundBoostFreeSelection|background.*boost/i
  );
  assert.equal(
    preflight.status,
    'ready',
    preflight.error ?? 'preflight did not reach ready after the free-archetype child routing fix'
  );
  console.log('preflight =>', JSON.stringify({ status: preflight.status, error: preflight.error ?? null }));
  console.log('BACKGROUND_BOOSTS_OK=true');
} finally {
  await dispose();
}
