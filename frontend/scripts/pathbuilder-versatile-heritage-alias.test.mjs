/**
 * Regression: Pathbuilder records the generic "Versatile Heritage" for the
 * Human versatile heritage; WG stores "Versatile Human".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-versatile-heritage-1596172.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(
    join(here, 'fixtures', 'pathbuilder-versatile-heritage-1596172-derived.json'),
    'utf8'
  )
);

assert.equal(share.build_id, '1596172');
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
  const preflight = await importer.preflightPathbuilderImport('1596172', {
    fetchImpl,
    derivedBuildId: '1596172',
  });
  const title = preflight.status === 'selection-required' ? preflight.selection?.title ?? '' : '';
  assert.doesNotMatch(title, /Select a Heritage/i);
  console.log('preflight =>', JSON.stringify({ status: preflight.status, title }));
  console.log('VERSATILE_HERITAGE_ALIAS_OK=true');
} finally {
  await dispose();
}
