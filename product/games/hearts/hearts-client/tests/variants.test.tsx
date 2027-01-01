import { expect, test } from 'bun:test';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsFrame } from '@product/hearts-client/hearts-frame';
import { scorebook } from '@product/hearts-client/hearts-scorebook';
import { sweepResult } from '@product/hearts-client/hearts-sweep';
import { JACK_OF_DIAMONDS } from '@product/hearts-shared/card-values';
import {
  type Card,
  DECK,
  RANKS,
  SUITS,
} from '@product/hearts-shared/hearts-cards';
import { encodeHearts } from '@product/hearts-shared/hearts-position';
import { DEFAULT_HEARTS_RULES } from '@product/hearts-shared/hearts-variants';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

function moonSweepPlays(): readonly Card[] {
  const plays: Card[] = ['2C', '3C', '4C', 'AC'];
  const used = new Set<Card>(plays);
  const rest = DECK.filter((c) => !used.has(c));
  const ordered = (['C', 'D', 'S', 'H'] as const).flatMap((suit) =>
    rest.filter((c) => c.endsWith(suit))
  );
  for (let trick = 0; trick < 12; trick++) {
    const chunk = ordered.slice(trick * 4, trick * 4 + 4);
    const highest = chunk[3];
    if (highest !== undefined) plays.push(highest, ...chunk.slice(0, 3));
  }
  return plays;
}

function renderVariantBoard(
  overrides: Partial<GameBoardProps>,
  actions: string[] = []
) {
  const props: GameBoardProps = {
    position: encodeHearts({
      deal: 1,
      phase: 'play',
      scores: [0, 0, 0, 0],
      lead: 0,
      plays: [],
      last: null,
    }),
    orientation: 'white',
    interactive: true,
    sound: false,
    syncKey: 0,
    setup: null,
    hand: '2CJDQSAH',
    committed: [],
    commitment: null,
    testId: 'hearts',
    onAction: (action) => actions.push(action),
    ...overrides,
  };
  const view = renderBoard(() => (
    <HeartsBoard
      position={props.position}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      setup={props.setup}
      hand={props.hand}
      committed={props.committed}
      commitment={props.commitment}
      testId={props.testId}
      onAction={props.onAction}
    />
  ));
  flush();
  return view;
}

test('Omnibus Jack of Diamonds displays a -10 bonus mark on JD', () => {
  const position = encodeHearts({
    rules: { ...DEFAULT_HEARTS_RULES, jackOfDiamonds: true },
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: [],
    last: null,
  });
  renderVariantBoard({ position, hand: `2C${JACK_OF_DIAMONDS}QS2H` });
  expect(
    byTestId('hearts-card-JD').querySelector('[data-hearts-points]')
      ?.textContent
  ).toBe('-10');
  expect(
    byTestId('hearts-card-QS').querySelector('[data-hearts-points]')
      ?.textContent
  ).toBe('+13');
});

for (const sweep of ['sun', 'moon'] as const) {
  test(`the claim names the last two tricks and previews shooting the ${sweep}`, () => {
    const actions: string[] = [];
    const position = encodeHearts({
      rules: { ...DEFAULT_HEARTS_RULES, shootTheSun: sweep === 'sun' },
      deal: 1,
      phase: 'play',
      scores: [0, 0, 0, 0],
      lead: 0,
      plays: RANKS.slice(0, 11).flatMap((rank) =>
        SUITS.map((suit): Card => `${rank}${suit}`)
      ),
      last: null,
    });
    const view = renderVariantBoard({ position, hand: 'KCAC' }, actions);
    const claim = byTestId('hearts-claim');
    expect(claim.textContent).toContain('Claim 2 tricks');
    expect(view.container.textContent).toContain(`shoot the ${sweep}`);
    expect(actions).toEqual([]);
    fireEvent.click(claim);
    expect(actions).toEqual(['claim']);
  });
}

for (const [format, points] of [
  ['classic', -8],
  ['spot', 17],
] as const) {
  test(`an ordinary claim counts the two remaining hearts and bonus jack under ${format} scoring`, () => {
    const remaining = new Set<Card>([
      'KC',
      'AC',
      'KD',
      'AD',
      'JD',
      'AS',
      'KH',
      'AH',
    ]);
    const position = encodeHearts({
      rules: { ...DEFAULT_HEARTS_RULES, format, jackOfDiamonds: true },
      deal: 1,
      phase: 'play',
      scores: [0, 0, 0, 0],
      lead: 0,
      plays: DECK.filter((card) => !remaining.has(card)),
      last: null,
    });
    const view = renderVariantBoard({
      position,
      hand: 'KCAC',
      orientation: 'red',
    });
    expect(view.container.textContent).toContain(
      `win the rest for ${points} points`
    );
  });
}

test('Shooter Choice renders interactive add and subtract controls for the moon shooter', () => {
  const actions: string[] = [];
  const position = encodeHearts({
    format: 'single',
    rules: { ...DEFAULT_HEARTS_RULES, format: 'single', moon: 'choice' },
    deal: 1,
    phase: 'moon',
    scores: [0, 0, 0, 0],
    lead: 1,
    plays: moonSweepPlays(),
    last: null,
  });
  renderVariantBoard({ position, hand: '', orientation: 'white' }, actions);
  expect(byTestId('hearts-moon-choice').textContent).toContain(
    'You shot the moon!'
  );
  fireEvent.click(byTestId('hearts-moon-sub'));
  fireEvent.click(byTestId('hearts-moon-add'));
  expect(actions).toEqual(['moon:sub', 'moon:add']);
});

test('heartsFrame exposes all nine house-rule option groups and summarizes them in target', () => {
  expect(heartsFrame.options.map((option) => option.id)).toEqual([
    'format',
    'jack',
    'moon',
    'sun',
    'passing',
    'breaking',
    'lead',
    'target',
    'pass-count',
  ]);
  const summary = heartsFrame.target?.(
    encodeHearts({
      format: 'quick',
      rules: {
        format: 'quick',
        jackOfDiamonds: true,
        moon: 'choice',
        shootTheSun: true,
        passing: 'none',
        breaking: 'open',
      },
      deal: 1,
      phase: 'play',
      scores: [0, 0, 0, 0],
      lead: 0,
      plays: [],
      last: null,
    })
  );
  expect(summary).toContain('Quick · Play to 50');
  expect(summary).toContain('Jack of diamonds −10');
  expect(summary).toContain('Moon choice');
  expect(summary).toContain('Shoot the sun');
  expect(summary).toContain('No passing');
});

test('replay identifies the only missed scoring trick from the last seat', () => {
  const moves = [
    {
      label: '1',
      before:
        'hearts:1:play:0,0,0,0:0:2C3C5C8CADJD3D7DTS3S5S8S9SAS6S4S6DKD8DTDTC4CKH9C7S2SKSJS2H7H4H5HAC6CKCJHQC7C4D5DJC6H3HAHQD9D9HQH2D8HQS:-',
      action: 'TH',
      after: 'hearts:2:pass:25,1,0,0:-::25,1,0,0',
    },
  ];
  const note = scorebook(moves, 'white')?.rows[0]?.note;
  expect(note).toContain('Trick 6');
  expect(note).toContain('Ace of clubs could have won it');
  expect(scorebook(moves, 'black')?.rows[0]?.note).not.toContain(
    'missed points'
  );
});

test('a private pass critique is visible for its own seat and deal only', () => {
  const moves = [
    {
      label: 'Pass',
      before: 'hearts:1:pass:0,0,0,0:-::-',
      after: 'hearts:1:play:0,0,0,0:0::-',
    },
    {
      label: 'End',
      before: 'hearts:1:play:0,0,0,0:0::-',
      after: 'hearts:2:pass:13,4,6,3:-::13,4,6,3',
    },
    {
      label: 'End',
      before: 'hearts:2:play:13,4,6,3:0::-',
      after: 'hearts:3:pass:26,14,6,6:-::13,10,0,3',
    },
  ];
  const choices = [
    {
      ply: 0,
      side: 'white' as const,
      hand: '6CACTDASAH',
      commitment: '6CACTD',
    },
  ];
  const rows = scorebook(moves, 'white', choices)?.rows;
  expect(rows?.[0]?.note).toContain('Passing clears clubs');
  expect(rows?.[0]?.note).toContain('High spades');
  expect(rows?.[1]?.note).toBe('');
  expect(scorebook(moves, 'black', choices)?.rows[0]?.note).toBe('');
});

test('a settled sweep names the shooter even with an Omnibus bonus', () => {
  const name = () => 'Morgan';
  expect(sweepResult('hearts:2:pass:0,26,26,26:-::0,26,26,26', name)).toBe(
    'Morgan shot the moon!'
  );
  expect(
    sweepResult('hearts:2:pass:-62,0,0,0:-::-62,0,0,0:jd.msub.sun', name)
  ).toBe('Morgan shot the sun!');
  expect(
    sweepResult('hearts:2:pass:13,4,6,3:-::13,4,6,3', name)
  ).toBeUndefined();
});
