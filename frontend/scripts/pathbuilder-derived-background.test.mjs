/**
 * Regression: some shares omit characterData.background entirely; the JSON
 * export is authoritative and must supply it before identity mapping.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-derived-background-1596148.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-derived-background-1596148-derived.json'), 'utf8')
);

assert.equal(share.build_id, '1596148');
assert.equal(derived.success, true);
assert.equal(derived.build.name, share.build.characterData.characterName);
assert.equal(share.build.characterData.background, undefined);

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
  const preflight = await importer.preflightPathbuilderImport('1596148', {
    fetchImpl,
    derivedBuildId: '1596148',
  });
  const error = preflight.status === 'error' ? preflight.error ?? '' : '';
  assert.doesNotMatch(error, /missing background/i);
  console.log('preflight =>', JSON.stringify({ status: preflight.status, error: preflight.error ?? null }));
  console.log('DERIVED_BACKGROUND_OK=true');
} finally {
  await dispose();
}
