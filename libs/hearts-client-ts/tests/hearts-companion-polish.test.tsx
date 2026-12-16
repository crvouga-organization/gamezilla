import { describe, expect, test } from 'bun:test';
import { HeartsBoard } from '@libs/hearts-client-ts/hearts-board';
import { heartsGameClient } from '@libs/hearts-client-ts/hearts-game-client';
import { heartsPresentation } from '@libs/hearts-client-ts/hearts-presentation';
import { heartsCompanion } from '@libs/hearts-client-ts/hearts-review';
import { DECK } from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  encodeHearts,
  type Seat,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import { legalCards, seatToPlay } from '@libs/hearts-shared-ts/hearts-tricks';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  type GameCuePort,
  GameCuePortProvider,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { renderBoard } from './render';

function renderWithCuePort(ui: () => JSX.Element, feels: GameCue[]) {
  const { clock, timers } = createHarnessClock();
  const port: GameCuePort = {
    play: () => undefined,
    feel: (cue) => feels.push(cue),
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <GameCuePortProvider port={port}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          {ui()}
        </TaskContext>
      </GameCuePortProvider>
    </ClockProvider>
  ));
  return { view, clock };
}

function encodePlay(
  plays: readonly (typeof DECK)[number][],
  format?: 'spot',
  deal = 1
): string {
  return encodeHearts({
    deal,
    ...(format ? { format } : {}),
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: [...plays],
    last: null,
  });
}

function fiftyTwoCardDonePosition(): string {
  let state = encodeHearts({
    deal: 4,
    phase: 'play',
    scores: [95, 95, 95, 95],
    lead: 0,
    plays: [],
    last: null,
  });
  const hands: Record<Seat, (typeof DECK)[number][]> = {
    0: DECK.filter((_, i) => i % 4 === 0),
    1: DECK.filter((_, i) => i % 4 === 1),
    2: DECK.filter((_, i) => i % 4 === 2),
    3: DECK.filter((_, i) => i % 4 === 3),
  };
  let history = '';
  for (let turn = 0; turn < 52; turn += 1) {
    const pos = decodeHearts(state);
    if (!pos) throw new Error('invalid state');
    const seat = seatToPlay(pos);
    if (seat === null) throw new Error('missing seat');
    const card = legalCards(pos, seat, hands[seat])[0];
    if (!card) throw new Error('missing legal card');
    const next = heartsRules.play(state, card, history, []);
    if (!next) throw new Error('illegal play');
    hands[seat] = hands[seat].filter((c) => c !== card);
    history = next.history;
    state = next.position;
  }
  return state;
}

function qosAndSpotMoves() {
  const qosBefore = encodePlay(['2C', '3C', '4C', '5C', '2S', '3S', '4S']);
  const qosAfter = encodePlay(['2C', '3C', '4C', '5C', '2S', '3S', '4S', 'QS']);
  const qosNext = encodePlay([
    '2C',
    '3C',
    '4C',
    '5C',
    '2S',
    '3S',
    '4S',
    'QS',
    '6S',
  ]);
  const spotBefore = encodePlay(
    ['2C', '3C', '4C', '5C', '2D', '2H', '5D', '6D', '5H', '3H', '4H'],
    'spot',
    2
  );
  const spotAfter = encodePlay(
    ['2C', '3C', '4C', '5C', '2D', '2H', '5D', '6D', '5H', '3H', '4H', 'AH'],
    'spot',
    2
  );
  const spotNext = encodePlay(
    [
      '2C',
      '3C',
      '4C',
      '5C',
      '2D',
      '2H',
      '5D',
      '6D',
      '5H',
      '3H',
      '4H',
      'AH',
      '2H',
    ],
    'spot',
    2
  );
  const passBefore = 'hearts:1:pass:0,0,0,0:-::-';
  const passAfter = 'hearts:1:play:0,0,0,0:0::-';
  return {
    qosAfter,
    moves: [
      { before: qosBefore, after: qosAfter, action: 'QS', label: 'Q♠' },
      { before: qosAfter, after: qosNext, action: '6S', label: '6♠' },
      { before: spotBefore, after: spotAfter, action: 'AH', label: 'A♥' },
      { before: spotAfter, after: spotNext, action: '2H', label: '2♥' },
      { before: passBefore, after: passAfter, action: '2H3H4H', label: 'Pass' },
      { before: passBefore, after: passAfter, action: 'QSKSTD', label: 'Pass' },
    ],
  };
}

describe('Hearts presentation, study, and suggest', () => {
  test('wires lazy companion, Study, and featured quickActions', async () => {
    const featured = heartsGameClient.actions
      .filter((a) => a.featured)
      .map((a) => a.kind);
    expect(featured).toEqual(['vs-human', 'vs-bot']);
    expect(await heartsPresentation.companion?.()).toBe(heartsCompanion);

    const Study = heartsPresentation.Study;
    if (!Study) throw new Error('Missing Study');
    const view = renderBoard(() => <Study onExit={() => undefined} />);
    flush();
    view.container
      .querySelector<HTMLButtonElement>('[data-testid="study-hint"]')
      ?.click();
    flush();
    expect(
      view.container.querySelector(
        '[data-testid="study-board"] [data-suggested="true"]'
      )
    ).not.toBeNull();
  });

  test('suggest uses hand for both play and pass phases', () => {
    const playPos = encodePlay(['2C', '3C', '4C', '5C', '2S', '3S', '4S']);
    const playHint = heartsCompanion.suggest(playPos, '6STSQS');
    expect(playHint?.action).toBe('TS');
    expect(playHint?.steps.length).toBe(2);

    const passPos = encodeHearts({
      deal: 1,
      phase: 'pass',
      scores: [0, 0, 0, 0],
      lead: null,
      plays: [],
      last: null,
    });
    const passHint = heartsCompanion.suggest(
      passPos,
      '2C3C4C7C9CJCQDTDKD2H3HQSAS'
    );
    expect(passHint?.action.length).toBe(6);
    expect(passHint?.action).toContain('QS');
    expect(passHint?.steps.length).toBe(2);
  });
});

describe('Hearts companion review grading', () => {
  test('grades avoidable QoS, Spot Hearts loss, and passes', () => {
    const { qosAfter, moves } = qosAndSpotMoves();
    const reviewer = heartsCompanion.review({ viewer: 'white', moves });
    const verdicts = Array.from({ length: 6 }, () => reviewer.next());
    expect(verdicts[0]?.grade).toBe('blunder');
    expect(verdicts[0]?.better?.action).toBe('6S');
    expect(verdicts[0]?.remarks[0]?.topic).toBe('heartsRisk');
    expect(verdicts[2]?.grade).toBe('blunder');
    expect(verdicts[2]?.better?.action).toBe('2H');
    expect(verdicts[4]?.grade).toBe('mistake');
    expect(verdicts[4]?.remarks[0]?.topic).toBe('heartsPass');
    expect(verdicts[5]?.grade).toBe('great');
    expect(heartsCompanion.greet({}).topic).toBe('heartsPass');
    expect(heartsCompanion.watch(qosAfter)[0]?.topic).toBe('heartsRisk');
  });

  test('catches blown Moon defense and emits heartsBroken/heartsVoid topics', () => {
    const base = [
      '2C',
      '3C',
      '4C',
      '5C',
      '2S',
      'QS',
      'KS',
      '3S',
      '9D',
      '7H',
      '8D',
    ] as const;
    const moonBefore = encodePlay(base);
    const moonAfter = encodePlay([...base, '2D']);
    const moonT4a = encodePlay([...base, '2D', 'AD']);
    const moonT4b = encodePlay([...base, '2D', 'AD', '3D']);
    const moonT4c = encodePlay([...base, '2D', 'AD', '3D', '4D']);
    const moonEnd = encodePlay([...base, '2D', 'AD', '3D', '4D', 'KD']);
    const reviewer = heartsCompanion.review({
      viewer: 'white',
      moves: [
        { before: moonBefore, after: moonAfter, action: '2D', label: '2♦' },
        { before: moonAfter, after: moonT4a, action: 'AD', label: 'A♦' },
        { before: moonT4a, after: moonT4b, action: '3D', label: '3♦' },
        { before: moonT4b, after: moonT4c, action: '4D', label: '4♦' },
        { before: moonT4c, after: moonEnd, action: 'KD', label: 'K♦' },
      ],
    });
    const missedStop = reviewer.next();
    expect(missedStop?.grade).toBe('blunder');
    expect(missedStop?.better?.action).toBe('KD');
    expect(heartsCompanion.outlook(moonBefore, 'white').topic).toBe(
      'heartsVoid'
    );
    expect(
      heartsCompanion.outlook(
        encodePlay(['2C', '3C', '4C', '5C', '2H', '3H', '4H', '5H']),
        'black'
      ).topic
    ).toBe('heartsBroken');
  });
});

describe('Hearts board final trick visibility', () => {
  test('preserves final trick visually on 52-card done position', () => {
    const view = renderBoard(() => (
      <HeartsBoard
        position={fiftyTwoCardDonePosition()}
        orientation="white"
        interactive={false}
        sound={false}
        syncKey={52}
        setup={null}
        hand=""
        committed={[]}
        commitment={null}
        testId="done-board"
        onAction={() => undefined}
      />
    ));
    flush();
    expect(
      view.container.querySelectorAll('[data-testid$="-played"]').length
    ).toBe(4);
    expect(view.container.querySelector('[data-trick-pile]')?.textContent).toBe(
      '13'
    );
  });
});

describe('Hearts board polish', () => {
  test('renders suggested, pass chevron, recent pass cards, and Hearts Broken pulse', () => {
    const passPos = encodeHearts({
      deal: 1,
      phase: 'pass',
      scores: [0, 0, 0, 0],
      lead: null,
      plays: [],
      last: null,
    });
    const [pos, setPos] = createSignal(passPos);
    const [hand, setHand] = createSignal('2C3C4C5C6C7C8C9CTCJCQCKC2D');
    const [suggested, setSuggested] = createSignal<string | null>('2C3C4C');
    const { view, clock } = renderWithCuePort(
      () => (
        <HeartsBoard
          position={pos()}
          orientation="white"
          interactive
          sound={false}
          syncKey={0}
          setup={null}
          hand={hand()}
          committed={[]}
          commitment={null}
          suggested={suggested()}
          testId="polish"
          onAction={() => undefined}
        />
      ),
      []
    );
    flush();
    expect(
      view.container.querySelector('[data-direction="left"]')
    ).not.toBeNull();
    expect(
      view.container.querySelectorAll('[data-suggested="true"]').length
    ).toBe(3);
    expect(view.container.querySelector('[data-hearts-broken]')).toBeNull();
    setHand('2C3C4C5C6C7C8C9CTCJCAHKHQS');
    setSuggested('2C');
    setPos(encodePlay([]));
    flush();
    expect(view.container.querySelectorAll('[data-recent="true"]').length).toBe(
      3
    );
    clock.advance(2500);
    flush();
    expect(view.container.querySelectorAll('[data-recent="true"]').length).toBe(
      0
    );
    setPos(encodePlay(['2C', '3C', '4C', '5C', '2H']));
    flush();
    expect(
      view.container.querySelector('[data-hearts-broken="pulse"]')
    ).not.toBeNull();
  });
});

describe('Hearts board drag cues', () => {
  test('emits select haptic when dragging a playable card', () => {
    const feels: GameCue[] = [];
    const { view } = renderWithCuePort(
      () => (
        <HeartsBoard
          position={encodePlay([])}
          orientation="white"
          interactive
          sound={false}
          syncKey={0}
          setup={null}
          hand="2C3C4C"
          committed={[]}
          commitment={null}
          testId="drag-feel"
          onAction={() => undefined}
        />
      ),
      feels
    );
    flush();
    const card = view.container.querySelector<HTMLButtonElement>(
      'button[data-card="2C"]'
    );
    if (!card) throw new Error('Missing card 2C');
    card.setPointerCapture = () => undefined;
    card.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 0,
        buttons: 1,
        clientX: 30,
        clientY: 400,
        pointerId: 1,
        isPrimary: true,
      })
    );
    card.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        button: 0,
        buttons: 1,
        clientX: 30,
        clientY: 360,
        pointerId: 1,
        isPrimary: true,
      })
    );
    flush();
    expect(feels).toEqual(['select']);
  });
});
