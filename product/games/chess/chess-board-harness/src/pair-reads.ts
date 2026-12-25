import { hasHeldPiece } from '@pkgs/chess-board-root-client-ts/testing';
import { Chess } from 'chess.js';
import type { BoardWorld } from './board-world';
import type { PairApp } from './pair-world';
import { pairOf } from './pair-world';
import { INITIAL, REPLACEMENT } from './positions';

const moved = new Chess(INITIAL);
moved.move('e4');
const positions = new Map([
  [new Chess(INITIAL).fen(), 'opening'],
  [moved.fen(), 'moved'],
  [new Chess(REPLACEMENT).fen(), 'replacement'],
]);
function readSeparateBoard(app: PairApp) {
  const present = !app.closed();
  const probe = present ? app.probe() : undefined;
  const position = present
    ? positions.get(new Chess(probe?.fen).fen())
    : 'absent';
  if (position === undefined)
    throw new Error('Unexpected separate board position');
  return {
    present: present && app.root.isConnected,
    position,
    selected: probe?.selected !== null && probe !== undefined,
    held: present && hasHeldPiece(app.host),
    interactive: probe?.interactive ?? false,
    soundEnabled: present && app.config().sound !== false,
    offers: app.moveDetails().map((move) => move.from + ' to ' + move.to),
  };
}
export const readPairModel = (w: BoardWorld) => {
  const pair = pairOf(w);
  return {
    chessboards: {
      first: readSeparateBoard(pair.first),
      second: readSeparateBoard(pair.second),
    },
    heardBoardSounds: pair.audio.played(),
  };
};
