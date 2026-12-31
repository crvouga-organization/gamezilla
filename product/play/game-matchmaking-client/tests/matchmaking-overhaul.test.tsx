import { afterEach, describe, expect, mock, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  liveClockLabel,
  liveClockStepMs,
} from '@product/game-matchmaking-client/multiplayer-format';
import { MultiplayerSeat } from '@product/game-matchmaking-client/multiplayer-seat';
import { MultiplayerStatus } from '@product/game-matchmaking-client/multiplayer-status';
import { ReturnOffer } from '@product/game-matchmaking-client/return-to-game-offer';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { cleanup, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FINISHED, GAME, mountScreen } from './matchmaking-screen-fixture';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const YOU = {
  avatar: <Observation testId="you-avatar" />,
  name: <Observation testId="you-name">River</Observation>,
};

describe('searching stage UX', () => {
  test('shows pool rating on seat, expanding range, and grammatical elapsed time', () => {
    const view = mountScreen({
      stage: 'searching',
      props: {
        you: YOU,
        search: {
          players: 2,
          gameName: 'Chess',
          gameId: games.chess,
          timeControl: '5+0',
          seconds: 1,
          rating: '1623',
          range: { radius: 60, maxRadius: 400, widest: false },
        },
      },
    });
    expect(screen.getByTestId('multiplayer-search-rating').textContent).toBe(
      '(1623)'
    );
    expect(screen.getByTestId('multiplayer-waiting-range').textContent).toBe(
      'Matching within ±60 rating'
    );
    expect(screen.getByRole('timer').textContent).toBe('1 second');

    view.set({
      search: {
        players: 2,
        gameName: 'Chess',
        gameId: games.chess,
        timeControl: '5+0',
        seconds: 65,
        rating: '1623',
        range: { radius: 400, maxRadius: 400, widest: true },
      },
    });
    expect(screen.getByRole('timer').textContent).toBe('1m 05s');
    expect(screen.getByTestId('multiplayer-waiting-range').textContent).toBe(
      'Widest rating range (±400)'
    );

    view.set({ online: false });
    expect(screen.queryByTestId('multiplayer-waiting-range')).toBeNull();
  });
});

describe('time control picker UX', () => {
  test('shows pool ratings and the daily explanation only in clock help', () => {
    mountScreen({
      stage: 'idle',
      props: {
        find: { players: 2, timed: true, timeControl: '5+0' },
        ratings: [
          { pool: 'blitz', rating: 1623, games: 41 },
          { pool: 'rapid', rating: 1488, games: 4 },
        ],
      },
    });
    screen.getByTestId('multiplayer-clock-select').click();
    expect(document.body.textContent).not.toContain('1623');
    screen.getByTestId('multiplayer-clock-guide').click();
    expect(document.body.textContent).toContain('1623');
    expect(document.body.textContent).toContain('1488?');
    expect(document.body.textContent).toContain('Daily clocks');
  });
});

describe('live clock tenths precision', () => {
  test('shows tenths under 10 seconds and whole seconds otherwise', () => {
    expect(liveClockLabel(0)).toBe('0:00');
    expect(liveClockLabel(4800)).toBe('0:04.8');
    expect(liveClockLabel(9950)).toBe('0:10.0');
    expect(liveClockLabel(10_000)).toBe('0:10');
    expect(liveClockLabel(65_000)).toBe('1:05');
    expect(liveClockStepMs(4850)).toBe(50);
    expect(liveClockStepMs(15_300)).toBe(300);
  });
});

test('a third seat keeps its profile and rating slots through the result', () => {
  const [finished, setFinished] = createSignal(false);
  const view = renderMatchFrame(frameFixture(), () => (
    <MultiplayerSeat
      game={{
        ...MATCH,
        red_id: 'carol',
        red_rating: '1520',
        red_rating_diff: -8,
        outcome: finished() ? 'white' : 'ongoing',
      }}
      position={MATCH.fen}
      side="red"
      own={false}
      near={false}
      viewer={VIEWER}
    />
  ));
  const chip = view.getByTestId('multiplayer-seat-red');
  expect(chip.dataset['profileId']).toBe('carol');
  const rating = view.getByTestId('multiplayer-seat-red-rating');
  const name = rating.parentElement?.querySelector(
    '[data-component="NameText"]'
  );
  expect(name).toBeTruthy();
  expect(view.queryByTestId('multiplayer-seat-red-rating-diff')).toBeNull();
  setFinished(true);
  flush();
  expect(view.getByTestId('multiplayer-seat-red-rating')).toBe(rating);
  expect(rating.parentElement?.lastElementChild).toBe(rating);
  expect(chip.querySelector('[data-component="NameText"]')).toBe(name ?? null);
  expect(view.getByTestId('multiplayer-seat-red-rating-diff').textContent).toBe(
    '-8'
  );
});

describe('player seats ratings and post-game deltas', () => {
  test('a casual result never shows a stale rating change on the seat', () => {
    const view = renderMatchFrame(frameFixture(), () => (
      <MultiplayerSeat
        game={{
          ...MATCH,
          stakes: 'casual',
          outcome: 'white',
          white_rating_diff: 14,
        }}
        position={MATCH.fen}
        side="white"
        own
        near
        viewer={VIEWER}
      />
    ));
    expect(view.queryByTestId('multiplayer-seat-white-rating-diff')).toBeNull();
  });

  test('shows own rating during play and rating diff after finish', () => {
    const view = renderMatchFrame(frameFixture(), () => (
      <MultiplayerSeat
        game={{
          ...MATCH,
          outcome: 'white',
          white_rating: '1500?',
          white_rating_diff: 14,
        }}
        position={MATCH.fen}
        side="white"
        own
        near
        viewer={VIEWER}
      />
    ));
    expect(view.getByTestId('multiplayer-seat-white-rating').textContent).toBe(
      '(1500?)'
    );
    expect(
      view.getByTestId('multiplayer-seat-white-rating-diff').textContent
    ).toBe('+14');
  });
});

describe('draw and rematch offered states and offline command safety', () => {
  test('shows Draw offered on stage and commands menu, and disables commands offline', () => {
    const view = mountScreen({
      stage: 'playing',
      props: {
        game: {
          ...GAME,
          draw: 'offered',
          drawVotes: { agreed: 2, total: 4 },
        },
      },
    });
    const offered = screen.getByTestId('multiplayer-draw-offered');
    expect(offered.hasAttribute('disabled')).toBe(true);
    expect(offered.textContent).toContain('Draw offered (2/4)');

    screen.getByTestId('multiplayer-open-commands').click();
    expect(
      screen.getByTestId('multiplayer-draw-offered-row').textContent
    ).toContain('2 of 4 players agreed.');

    view.set({ online: false, game: GAME });
    const offers = screen.getAllByRole('button', {
      name: 'Draw',
    });
    expect(offers).toHaveLength(2);
    for (const id of ['multiplayer-offer-draw', 'multiplayer-offer-draw-now']) {
      const action = screen.getByTestId(id);
      expect(offers).toContain(action);
      expect(
        action.querySelector('[data-component="VisuallyHidden"]')
      ).toBeNull();
    }
    expect(
      screen.getByTestId('multiplayer-offer-draw').hasAttribute('disabled')
    ).toBe(true);
    expect(
      screen.getByTestId('multiplayer-resign').hasAttribute('disabled')
    ).toBe(true);
    expect(
      screen.getByTestId('multiplayer-flip-board').hasAttribute('disabled')
    ).toBe(false);
  });
});

describe('rematch offered states and main controls', () => {
  test('shows Rematch offered, vote counts, and clock on New opponent', () => {
    const view = mountScreen({
      stage: 'finished',
      props: {
        game: {
          ...FINISHED,
          timeControl: '5+0',
          rematch: 'offered',
          rematchVotes: { agreed: 2, total: 4 },
        },
      },
    });
    const dialog = screen.getByRole('dialog', { name: 'Game over' });
    expect(
      within(dialog).getByTestId('multiplayer-new-opponent').textContent
    ).toContain('5+0');
    const controls = document.querySelector<HTMLElement>(
      '[data-game-slot="controls"]'
    );
    expect(controls).not.toBeNull();
    expect(controls).toHaveAttribute('inert');
    if (controls !== null) {
      expect(
        within(controls).getByTestId('multiplayer-new-opponent').textContent
      ).toContain('5+0');
    }
    const offered = within(dialog).getByTestId('multiplayer-rematch-offered');
    expect(offered.hasAttribute('disabled')).toBe(true);
    expect(offered.textContent).toContain('Rematch offered (2/4)');

    view.set({
      game: {
        ...FINISHED,
        rematch: 'answer',
        rematchVotes: { agreed: 2, total: 4 },
      },
    });
    expect(
      within(dialog).getByRole('button', {
        name: 'Accept the multiplayer rematch (2/4)',
      })
    ).toBe(within(dialog).getByTestId('multiplayer-accept-rematch'));
    expect(
      within(dialog).getByTestId('multiplayer-accept-rematch').textContent
    ).toContain('(2/4)');
  });
});

describe('private setup status and rating progression', () => {
  test('shows private setup guidance and countdown instead of first move', () => {
    const time = createHarnessClock();
    const startedAt = time.clock.now();
    const view = renderMatchFrame(frameFixture(), () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <MultiplayerStatus
          game={{
            ...MATCH,
            revision: 0,
            setup_ready: '',
            time_control: '5+0',
            white_ms: 300_000,
            black_ms: 300_000,
            clock_at_ms: startedAt,
          }}
          viewer={VIEWER}
          winnerName="Bob"
          lowOnTime={null}
        />
      </ClockProvider>
    ));
    const announcement = view.getByTestId('multiplayer-announcement');
    expect(announcement.textContent).toContain('Choose your private setup.');
    expect(announcement).toHaveAttribute('role', 'status');
    const countdown = () =>
      view.getByTestId('multiplayer-first-move-countdown');
    expect(announcement.contains(countdown())).toBe(false);
    expect(announcement.textContent).not.toContain('Your turn.');
    expect(countdown().textContent).toContain('Finish your setup');
    flush();
    time.clock.advance(120_000);
    flush();
    expect(
      view.getByTestId('multiplayer-first-move-countdown').textContent
    ).toBe('Checking result…');
  });

  test('shows setup missed reason and updated rating figure', () => {
    const view = renderMatchFrame(frameFixture(), () => (
      <MultiplayerStatus
        game={{
          ...MATCH,
          outcome: 'white',
          reason: 'setup missed',
          white_rating: '1500',
          white_rating_diff: 14,
        }}
        viewer={VIEWER}
        winnerName="Alice"
        lowOnTime={null}
      />
    ));
    expect(view.getByTestId('multiplayer-announcement').textContent).toContain(
      "Private setup wasn't finished in time."
    );
    expect(view.getByTestId('multiplayer-rating-change').textContent).toContain(
      '+14 (1514)'
    );
  });
});

describe('live unfinished matched game return card', () => {
  test('names the game, opponent, time control and turn', () => {
    const onReturn = mock(() => undefined);
    const view = renderMatchFrame(
      frameFixture(),
      () => (
        <ReturnOffer
          game={{
            kind: 'matched',
            gameId: 'fixture',
            href: '/multiplayer/fixture',
            daily: null,
            live: {
              game: 'Fleet',
              playerId: 'bob',
              myTurn: true,
              timeControl: '5+0',
            },
          }}
          scope="matchmaking"
          finishFirst
          onReturn={onReturn}
        />
      ),
      { bob: 'Robin' }
    );
    const card = view.getByTestId('return-to-game');
    expect(card.textContent).toContain('Fleet with Robin');
    expect(card.textContent).toContain('Your move');
    expect(card.textContent).toContain('5+0');
  });
});
