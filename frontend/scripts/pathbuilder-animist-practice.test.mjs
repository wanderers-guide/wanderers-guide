/**
 * Regression: the Animist records its level-1 practice under the
 * "Animistic Practice" special slot / "Select Animistic Practice" prompt, while
 * WG titles the selector "Select a Practice".
 */
import assert from 'node:assert/strict';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const { importer, dispose } = await createPathbuilderHarness();
const getSpecialSelectionsForOperation = importer.getSpecialSelectionsForOperation;
assert.equal(typeof getSpecialSelectionsForOperation, 'function');

const result = getSpecialSelectionsForOperation({ title: 'Select a Practice' }, 1, {
  specialSelections: [
    { slot: 'Animistic Practice', prompt: 'Select Animistic Practice', value: 'Shaman' },
  ],
  feats: [],
});
assert.deepEqual(result, [{ name: 'Shaman', level: 1 }]);

console.log('ANIMIST_PRACTICE_OK=true');
await dispose();
