/**
 * Regression: the Driver background opens a predefined "Select a Lore"
 * selector (Driving Lore / Piloting Lore). The importer must select the real
 * option UUID, not only synthesize a free-text SKILL_LORE_* variable.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-predefined-lore-1596156.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-predefined-lore-1596156-derived.json'), 'utf8')
);

assert.equal(share.build_id, '1596156');
assert.equal(derived.success, true);
assert.deepEqual(derived.build.lores, [['Driving', 2]]);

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
  const preflight = await importer.preflightPathbuilderImport('1596156', {
    fetchImpl,
    derivedBuildId: '1596156',
  });
  const title = preflight.status === 'selection-required' ? preflight.selection?.title ?? '' : '';
  assert.doesNotMatch(title, /Select a Lore/i);
  console.log('preflight =>', JSON.stringify({ status: preflight.status, title }));
  console.log('PREDEFINED_LORE_OK=true');
} finally {
  await dispose();
}
