import { expect } from 'bun:test';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@libs/game-session-harness-ts/harness-game';
import { splitCommittedProposal } from '@libs/game-session-harness-ts/played-rules';
import { finishingSimulationExample } from '@libs/game-session-harness-ts/simulation-fixtures';
import { beginningSimulationExecution } from '@libs/game-session-shared-ts/simulation-session-launch';
import { CheckpointSimulation } from '@libs/game-session-shared-ts/simulation-session-state';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { present } from './present-value';
import { tournamentRoom } from './tournament-room';

export function arenaRoom(variant: HarnessGame, members: readonly string[]) {
  const room = tournamentRoom(members);
  const { current, play, send } = room;

  function ready() {
    const game = current();
    const fixtures = isTurnHarnessGame(variant) ? variant.fixtures : undefined;
    room.deal(fixtures?.knownDeal?.draws ?? []);
    for (const side of game.sides)
      if (game[side].kind === 'invitation')
        play(game[side].person, { operation: 'accept', side });
    for (const side of game.sides)
      play(game[side].person, { operation: 'ready' });
  }

  function playMove(ply: number, uci: string) {
    const game = current();
    const parts = splitCommittedProposal(uci);
    if (!parts) {
      play(game[game.turn].person, { operation: 'move', uci, ply });
      return;
    }
    for (const [index, side] of game.awaiting.entries()) {
      const commitment = present(parts[index], side);
      play(game[side].person, { operation: 'commit', commitment, ply });
    }
  }

  function chooseSetups(
    setups: Readonly<Partial<Record<string, string>>> | undefined
  ) {
    if (setups === undefined) return;
    const game = current();
    for (const side of game.sides) {
      const setup = setups[side];
      if (setup !== undefined && game[side].kind === 'person')
        play(game[side].person, { operation: 'setup', setup });
    }
  }

  function finishTable() {
    if (isTurnHarnessGame(variant)) {
      chooseSetups(variant.fixtures.setups);
      for (const [ply, uci] of variant.fixtures.firstSideVictory.entries())
        playMove(ply, uci);
    } else {
      const view = room.simulation();
      send(
        ROOM_SERVICE_IDENTITY,
        CheckpointSimulation({
          gameId: view.id,
          previousEpoch: null,
          execution: beginningSimulationExecution(view, [], null),
          position: finishingSimulationExample(variant).expectedPosition,
        })
      );
    }
    const game = current();
    expect(game.status).toBe('completed');
    expect(game.outcome).toStartWith('white wins');
    return game;
  }

  return { ...room, ready, finishTable };
}
