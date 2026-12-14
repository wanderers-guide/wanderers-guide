/**
 * Share-only imports must be first-class: a share link or ID alone has to reach
 * the character pipeline, and the separately generated JSON export is optional
 * enrichment. Export references must never be posted to the share endpoint, and
 * a share-only import must not claim that parity was verified.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';
import { parsePathbuilderReference } from '../src/process/import/pathbuilder/fetch-pathbuilder-share.ts';

const here = dirname(fileURLToPath(import.meta.url));
const share = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-versatile-heritage-900001.json'), 'utf8')
);

const { importer, dispose } = await createPathbuilderHarness();

after(async () => {
  await dispose();
});

test('parsePathbuilderReference separates share links, bare ids, and json.php exports', () => {
  assert.deepEqual(parsePathbuilderReference('1597410'), { kind: 'share', id: '1597410' });
  assert.deepEqual(
    parsePathbuilderReference('https://pathbuilder2e.com/launch.html?build=1597410'),
    { kind: 'share', id: '1597410' }
  );
  assert.deepEqual(
    parsePathbuilderReference('https://pathbuilder2e.com/app/fetch_emailed.php?emailedBuildID=1597410'),
    { kind: 'share', id: '1597410' }
  );
  assert.deepEqual(
    parsePathbuilderReference('https://pathbuilder2e.com/json.php?id=1597410'),
    { kind: 'export', id: '1597410' }
  );
  assert.deepEqual(
    parsePathbuilderReference('https://pathbuilder2e.com/json.php?jsonID=42'),
    { kind: 'export', id: '42' }
  );
  assert.deepEqual(parsePathbuilderReference('not a build reference'), { kind: 'unknown', id: '' });
  assert.deepEqual(parsePathbuilderReference(''), { kind: 'unknown', id: '' });
});

test('a share-only import succeeds without touching json.php and flags unverified parity', async () => {
  let shareRequests = 0;
  let derivedRequests = 0;

  const fetchImpl = async (url) => {
    if (url.includes('fetch_emailed.php')) {
      shareRequests++;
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
      derivedRequests++;
      throw new Error('a share-only import must not request the JSON export');
    }
    throw new Error('Unexpected URL: ' + url);
  };

  const outcome = await importer.importFromPathbuilderShare('900001', {
    silent: true,
    fetchImpl,
  });

  assert.equal(outcome.ok, true, outcome.ok ? '' : outcome.error);
  assert.equal(shareRequests, 1);
  assert.equal(derivedRequests, 0, 'no derived fetch may happen without an export ID');
  assert.ok(
    outcome.warnings.some(
      (warning) => warning.startsWith('parity:') && /not cross-checked/i.test(warning)
    ),
    'share-only imports must state that Pathbuilder calculated values were not cross-checked'
  );
});

test('an export reference is rejected before any share endpoint request', async () => {
  let requests = 0;
  const neverFetch = async () => {
    requests++;
    throw new Error('export references must never be fetched');
  };

  const outcome = await importer.importFromPathbuilderShare(
    'https://pathbuilder2e.com/json.php?id=1597410',
    { silent: true, fetchImpl: neverFetch }
  );
  assert.equal(outcome.ok, false);
  assert.match(outcome.ok ? '' : outcome.error, /JSON export ID/i);

  const preflight = await importer.preflightPathbuilderImport(
    'https://pathbuilder2e.com/json.php?id=1597410',
    { fetchImpl: neverFetch }
  );
  assert.equal(preflight.status, 'error');
  assert.match(preflight.status === 'error' ? preflight.error : '', /JSON export ID/i);

  assert.equal(requests, 0, 'the share endpoint must not receive an export id');
});
