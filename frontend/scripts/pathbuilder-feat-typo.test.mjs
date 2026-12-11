/**
 * Regression: Pathbuilder stores the Orc ancestry feat with a typo,
 * "Orc Weapon Famailiarity". The importer must resolve it to the WG feat
 * "Orc Weapon Familiarity" instead of failing preflight.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-feat-typo-1596174.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(
    join(here, 'fixtures', 'pathbuilder-feat-typo-1596174-derived.json'),
    'utf8'
  )
);

assert.equal(share.build_id, '1596174');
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
  const preflight = await importer.preflightPathbuilderImport('1596174', {
    fetchImpl,
    derivedBuildId: '1596174',
  });
  const failure = preflight.status === 'preflight-error' ? preflight.error ?? '' : '';
  assert.doesNotMatch(failure, /Famailiarity/i);
  console.log('preflight =>', JSON.stringify({ status: preflight.status }));
  console.log('FEAT_TYPO_ALIAS_OK=true');
} finally {
  await dispose();
}
