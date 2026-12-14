/**
 * Regression: Pathbuilder records a Cleric's sanctification under the
 * "Sanctification" special slot ("Select Cleric Sanctification"), not under a
 * "cause" prompt. The importer must map Holy/Unholy/Not Sanctified to the WG
 * selector options.
 */
import assert from 'node:assert/strict';

import { createPathbuilderHarness } from './pathbuilder-harness.mjs';

const { importer, dispose } = await createPathbuilderHarness();
const getSpecialSelectionsForOperation = importer.getSpecialSelectionsForOperation;
assert.equal(typeof getSpecialSelectionsForOperation, 'function');

const holy = getSpecialSelectionsForOperation({ title: 'Select Sanctification' }, 1, {
  specialSelections: [
    { slot: 'Sanctification', prompt: 'Select Cleric Sanctification', value: 'Holy' },
  ],
  feats: [],
});
assert.deepEqual(holy, [{ name: 'Holy', level: 1 }]);

const notSanctified = getSpecialSelectionsForOperation({ title: 'Select Sanctification' }, 1, {
  specialSelections: [
    { slot: 'Sanctification', prompt: 'Select Cleric Sanctification', value: 'Not Sanctified' },
  ],
  feats: [],
});
assert.deepEqual(notSanctified, [{ name: 'Not Sanctified', level: 1 }]);

console.log('SANCTIFICATION_OK=true');
await dispose();
