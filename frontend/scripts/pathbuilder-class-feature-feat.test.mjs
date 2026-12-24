/**
 * Regression: a class feature that grants a feat (a Fighter's Combat
 * Flexibility) stores the feat under a slot with no level. The JSON export
 * supplies the level, and the generic feat selector must consider the
 * character's class-category feats, not only slots containing "Feat".
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(
    join(here, 'fixtures', 'pathbuilder-class-feature-feat-1596192.json'),
    'utf8'
  )
);
const derived = JSON.parse(
  readFileSync(
    join(here, 'fixtures', 'pathbuilder-class-feature-feat-1596192-derived.json'),
    'utf8'
  )
);

assert.equal(share.build_id, '1596192');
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
  const preflight = await importer.preflightPathbuilderImport('1596192', {
    fetchImpl,
    derivedBuildId: '1596192',
  });
  const title = preflight.status === 'selection-required' ? preflight.selection?.title ?? '' : '';
  const level = preflight.status === 'selection-required' ? preflight.selection?.level ?? null : null;
  assert.notEqual(
    `${title}@${level}`,
    'Select a Feat@9',
    'Combat Flexibility feat must resolve to Blind-Fight'
  );
  console.log('preflight =>', JSON.stringify({ status: preflight.status, title, level }));
  console.log('CLASS_FEATURE_FEAT_OK=true');
} finally {
  await dispose();
}
