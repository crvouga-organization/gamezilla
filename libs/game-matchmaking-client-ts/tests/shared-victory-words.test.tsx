import { afterEach, expect, test } from 'bun:test';
import { multiplayerResultShown } from '@libs/game-matchmaking-client-ts/multiplayer-outcome';
import { MultiplayerResultCard } from '@libs/game-matchmaking-client-ts/multiplayer-result-card';
import { MultiplayerStatus } from '@libs/game-matchmaking-client-ts/multiplayer-status';
import { useMultiplayerViewer } from '@libs/game-matchmaking-client-ts/use-multiplayer-viewer';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
} from './multiplayer-presentation-fixture';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

const PEOPLE = { alice: 'Alice', bob: 'Bob', carol: 'Carol', dan: 'Dan' };

const TOLD = [
  {
    outcome: 'white,red',
    others: 'Alice and Carol won',
    told: { alice: 'won', bob: 'lost', carol: 'won', dan: 'lost', guest: '' },
  },
  {
    outcome: 'black,red,blue',
    others: 'Bob, Carol and Dan won',
    told: { alice: 'lost', bob: 'won', carol: 'won', dan: 'won', guest: '' },
  },
  {
    outcome: 'red',
    others: 'Carol won',
    told: { alice: 'lost', bob: 'lost', carol: 'won', dan: 'lost', guest: '' },
  },
] as const;

function finished(outcome: MultiplayerGame['outcome']): MultiplayerGame {
  return {
    ...MATCH,
    red_id: 'carol',
    blue_id: 'dan',
    turn: '',
    outcome,
    reason: 'hundred',
  };
}

function Status(props: {
  readonly game: MultiplayerGame;
  readonly myId: string;
}) {
  const { viewer, winnerName } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  return (
    <MultiplayerStatus
      game={props.game}
      viewer={viewer()}
      winnerName={winnerName()}
      lowOnTime={null}
    />
  );
}

function wordsOf(shown: () => JSX.Element): string | null {
  const view = renderMatchFrame(frameFixture(), shown, PEOPLE);
  const words = view.getByTestId('multiplayer-announcement').textContent;
  view.unmount();
  return words;
}

test.each(TOLD)(
  '$outcome is told as a victory to everybody it names and as theirs to everybody else',
  ({ outcome, others, told }) => {
    const game = finished(outcome);
    for (const [person, verdict] of Object.entries(told)) {
      const sentence = `${verdict === 'won' ? 'You won' : others} the multiplayer game.`;
      expect(wordsOf(() => <Status game={game} myId={person} />)).toContain(
        sentence
      );
      expect(
        wordsOf(() => (
          <MultiplayerResultCard
            result={multiplayerResultShown(game, person)}
          />
        ))
      ).toContain(sentence);
    }
  }
);

test('a shared victory names nobody before the names of all its winners are read', () => {
  const local = slowLocalEngine(({ values: [id] }) =>
    Object.entries(PEOPLE)
      .filter(([person]) => person === id)
      .map(([, username]) => ({ username, deleted_at: null }))
  );
  let name: () => string = () => {
    throw new Error('Not mounted');
  };
  const Probe = () => {
    name = useMultiplayerViewer(
      () => finished('white,red'),
      () => 'bob'
    ).winnerName;
    return null;
  };
  renderWithI18n(() => (
    <ModerationProvider rules={shippedModerationRules()}>
      <local.Provider>
        <Probe />
      </local.Provider>
    </ModerationProvider>
  ));
  expect(name()).toBe('');
  local.answer();
  expect(name()).toBe('Alice and Carol');
});
