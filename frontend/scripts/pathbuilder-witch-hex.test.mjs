/**
 * Regression: the Witch records the initial hex under the "Hex Spells" special
 * slot / "Select Initial Hex" prompt, while WG titles the selector
 * "Select a Hex".
 */
import assert from 'node:assert/strict';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const { importer, dispose } = await createPathbuilderHarness();
const getSpecialSelectionsForOperation = importer.getSpecialSelectionsForOperation;
assert.equal(typeof getSpecialSelectionsForOperation, 'function');

const result = getSpecialSelectionsForOperation({ title: 'Select a Hex' }, 1, {
  specialSelections: [
    { slot: 'Hex Spells', prompt: 'Select Initial Hex', value: 'Phase Familiar' },
  ],
  feats: [],
});
assert.deepEqual(result, [{ name: 'Phase Familiar', level: 1 }]);

console.log('WITCH_HEX_OK=true');
await dispose();
