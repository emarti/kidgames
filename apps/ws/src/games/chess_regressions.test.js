import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CHESS_PRESET_IDS,
  isValidStartingPreset,
  newGameState,
  resetGame,
} from './chess_sim.js';

test('chess setup records only valid selected presets', () => {
  const state = newGameState();
  assert.equal(state.startingPreset, null);
  assert.equal(isValidStartingPreset('not-a-preset'), false);
  assert.equal(newGameState('not-a-preset').startingPreset, null);

  state.players[1].color = 'black';
  for (const presetId of CHESS_PRESET_IDS) {
    resetGame(state, presetId);
    assert.equal(state.startingPreset, presetId);
    assert.equal(state.players[1].color, 'black');
  }
});
