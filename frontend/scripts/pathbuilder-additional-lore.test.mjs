/**
 * Regression: a background can grant a fixed lore (Battle Mechanic -> Vehicle)
 * while the Additional Lore feat chooses another derived lore. The ADD-LORE
 * selector must not spend its choice on a variable the character already has.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-additional-lore-1596194.json'), 'utf8')
);
const derived = JSON.parse(
  readFileSync(
    join(here, 'fixtures', 'pathbuilder-additional-lore-1596194-derived.json'),
    'utf8'
  )
);

assert.equal(share.build_id, '1596194');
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
  const result = await importer.importFromPathbuilderShare('1596194', {
    fetchImpl,
    derivedBuildId: '1596194',
  });
  const error = result.ok ? '' : String(result.error ?? '');
  assert.doesNotMatch(
    error,
    /SKILL_LORE_FLOWERS|native WG variable.*missing/i,
    'Additional Lore must consume the unused derived lore'
  );
  console.log('import =>', JSON.stringify({ ok: result.ok, error }));
  console.log('ADDITIONAL_LORE_OK=true');
} finally {
  await dispose();
}
