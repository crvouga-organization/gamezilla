import { connectFourRules } from '@libs/connect-four-shared-ts/connect-four-rules';
import {
  type GameReplayPlayer,
  GameReplayScreenView,
} from '@libs/game-session-client-ts/game-replay-screen-view';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import { ConnectFourGameBoard } from './connect-four-frame';
import { connectFourPresentation } from './connect-four-presentation';
import { connectFourCompanion } from './connect-four-review';

const PLAYERS: readonly GameReplayPlayer[] = [
  {
    person: 'avery',
    plainName: 'avery',
    bot: false,
    local: false,
    sideLabel: 'Red circle',
    participant: { gameId: games.connectFour, side: 'white' },
    winner: false,
    you: true,
  },
  {
    person: '',
    plainName: 'Bot (medium)',
    bot: true,
    local: false,
    sideLabel: 'Yellow diamond',
    participant: { gameId: games.connectFour, side: 'black' },
    winner: false,
    you: false,
  },
];

/** A finished game in its replay, with the companion's Analyze line on offer. */
export function ConnectFourAnalysisReplay(props: {
  readonly position: string;
  readonly ply: number;
}): JSX.Element {
  const moves = untrack(() => connectFourRules.moves(props.position, '', []));
  const reviewer = connectFourCompanion.review({ moves, viewer: 'white' });
  const verdicts = moves.flatMap(() => reviewer.next() ?? []);
  const [ply, seek] = createSignal(untrack(() => props.ply));
  const position = () =>
    moves[ply() - 1]?.after ?? moves[0]?.before ?? connectFourRules.initial();
  return (
    <GameReplayScreenView
      players={PLAYERS}
      outcome={null}
      endedAt={null}
      ply={ply()}
      moves={moves.map((move, index) => ({
        label: move.label,
        sideLabel: index % 2 === 0 ? 'Red circle' : 'Yellow diamond',
      }))}
      moveHeading="Column"
      position={position()}
      reportOpen={false}
      review={{
        id: 'pop-out',
        total: moves.length,
        verdicts,
        summary: connectFourCompanion.recap({
          id: 'pop-out',
          viewer: 'white',
          outcome: 'lost',
          verdicts,
        }),
        sides: [
          { side: 'white', name: 'You', you: true },
          { side: 'black', name: 'Bot', you: false },
        ],
        pointed: null,
        onPoint: () => undefined,
        analysis: {
          moves,
          viewer: 'white',
          rules: connectFourRules,
          game: connectFourPresentation,
          suggest: connectFourCompanion.suggest,
        },
      }}
      onSeek={seek}
      onBack={() => undefined}
      board={
        <ConnectFourGameBoard
          interactive={false}
          position={position()}
          testId="game-replay-board"
          onAction={() => undefined}
        />
      }
    />
  );
}
