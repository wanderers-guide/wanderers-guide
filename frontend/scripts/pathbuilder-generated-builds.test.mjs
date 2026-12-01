/**
 * Generated-build import battery.
 *
 * The payloads in `fixtures/pathbuilder-generated-variants.json` were produced
 * by loading mutated Pathbuilder character data into the real Pathbuilder web
 * app and exporting the resulting build. Each share payload differs from its
 * base build in skill increases, trained skills, languages, and name, so the
 * battery exercises the importer against mechanics the three hand-built golden
 * fixtures do not cover.
 *
 * The variants are kept separate from the main import suite because each import
 * rebuilds the content package and runs the full operation engine. Run them with
 * `npm run test:pathbuilder-generated`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const variants = JSON.parse(
  readFileSync(join(here, 'fixtures', 'pathbuilder-generated-variants.json'), 'utf8')
);

/**
 * Choices the share payload does not record. These are the same overrides the
 * golden-build battery uses for each base character.
 */
const OVERRIDES = {
  arsene: { '3fd6a268-771b-49fc-93ed-9b53695d1a29:1': '29462' },
  wyvie: {
    '239d9483-1570-4121-8abd-9fb4197553e6:5': 'a11cc31f-cd06-4c47-adc8-32662129d845',
    '9634e28f-6bf8-4cb6-8eff-8e163365e8e5:13': '5d34efd0-5a27-4f88-a32c-7dbbe93f5ac5',
  },
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const { importer, dispose } = await createPathbuilderHarness();
after(async () => {
  await dispose();
});

for (const variant of variants) {
  test(`${variant.id} imports with verified mechanics`, async () => {
    const outcome = await importer.importFromPathbuilderShare('1643523', {
      silent: true,
      derivedOverride: variant.derived,
      fetchImpl: async () =>
        jsonResponse({
          success: true,
          version: '121',
          build: JSON.stringify(variant.share),
        }),
      selectionOverrides: OVERRIDES[variant.base] ?? {},
    });

    assert.equal(outcome.ok, true, `${variant.id}: ${outcome.error}`);
    assert.equal(outcome.character.name, variant.share.characterData.characterName);
    assert.equal(outcome.character.level, variant.share.characterData.characterLevel);
    assert.equal(outcome.character.details?.class?.name, variant.derived.class);
  });
}
