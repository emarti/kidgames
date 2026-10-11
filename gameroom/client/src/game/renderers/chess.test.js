import assert from 'node:assert/strict';
import test from 'node:test';

import { boardIndexForDisplayIndex } from './chess.js';

test('display squares map to the matching logical square in both orientations', () => {
  for (let displayIndex = 0; displayIndex < 64; displayIndex++) {
    assert.equal(boardIndexForDisplayIndex(displayIndex, false), displayIndex);
    assert.equal(boardIndexForDisplayIndex(displayIndex, true), 63 - displayIndex);
  }
});
