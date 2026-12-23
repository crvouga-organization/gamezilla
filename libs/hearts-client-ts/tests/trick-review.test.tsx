import { expect, test } from 'bun:test';
import { HeartsBoard } from '@libs/hearts-client-ts/hearts-board';
import { heartsFrame } from '@libs/hearts-client-ts/hearts-frame';
import { heartsLesson } from '@libs/hearts-client-ts/hearts-lesson';
import { heartsPresentation } from '@libs/hearts-client-ts/hearts-presentation';
import { decodeHearts } from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import { seatToPlay } from '@libs/hearts-shared-ts/hearts-tricks';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

function pile(name: string): RegExp {
  return new RegExp(`(^|· )${name}$`);
}

test('the lobby offers each format the shared authority accepts', () => {
  const choice = heartsFrame.options[0];
  if (choice?.kind !== 'choice') throw new Error('No format picker');
  for (const option of choice.options) {
    const text = heartsRules.configuration?.apply(
      heartsRules.initial(),
      choice.encode(option.value)
    );
    if (!text) throw new Error('Missing configured position');
    expect(choice.read(text)).toBe(option.value);
    expect(heartsPresentation.historyVariant?.(text)).toBe(option.label());
  }
});

test('review steps through completed tricks without submitting cards and returns live on an update', () => {
  const [played, setPlayed] = createSignal('2CTC4C9C5D6DAD2H');
  const sent: string[] = [];
  const view = renderBoard(() => (
    <HeartsBoard
      position={`hearts:1:play:0,0,0,0:0:${played()}:-:spot`}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      setup={null}
      hand="QS3HAH"
      committed={[]}
      commitment={null}
      testId="review"
      onAction={(action) => sent.push(action)}
    />
  ));
  const press = (name: string) =>
    fireEvent.click(view.getByRole('button', { name }));
  const faces = () => view.container.querySelectorAll('[data-filled="true"]');
  expect(byTestId('review-card-QS').textContent).toContain('+25');
  expect(byTestId('review-card-AH').textContent).toContain('+14');
  press('Review tricks · 2');
  expect(view.queryByRole('toolbar', { name: 'Your hand' })).toBeNull();
  expect(view.container.textContent).toContain('Trick 2 of 2');
  fireEvent.click(byTestId('review-card-TC'));
  expect(byTestId('review-seat-black-played').getAttribute('data-card')).toBe(
    'TC'
  );
  press('Replay trick');
  expect(faces()).toHaveLength(1);
  press('Next card');
  expect(faces()).toHaveLength(2);
  fireEvent.click(byTestId('review-card-AD'));
  expect(faces()).toHaveLength(4);
  press('Back to table');
  expect(view.getByRole('toolbar')).toBeDefined();
  press('2 · Review tricks');
  setPlayed((prev) => prev + '4H');
  flush();
  expect(faces()).toHaveLength(1);
  expect(view.getByRole('toolbar')).toBeDefined();
  expect(sent).toEqual([]);
});

test('the Spot challenge restores both decisions and refuses a losing follow', () => {
  const lesson = heartsLesson.find((step) => step.id === 'spot-hearts');
  if (!lesson) throw new Error('Missing Spot lesson');
  const start = lesson.initial();
  expect(lesson.play(start, 'JH', 0)).toBeNull();
  const between = lesson.play(start, 'AH', 0);
  if (!between) throw new Error('Ace should be accepted');
  expect(lesson.reachedGoal?.(between, 1)).toBe(false);
  const deal = decodeHearts(between);
  if (!deal) throw new Error('Missing second decision');
  expect(seatToPlay(deal)).toBe(0);
  expect(lesson.play(between, 'JH', 1)).toBeNull();
  const end = lesson.play(between, '8H', 1);
  if (!end) throw new Error('Eight should be accepted');
  expect(lesson.reachedGoal?.(end, 2)).toBe(true);
});

test('a spectator can replay only completed tricks and return to an unfinished trick without a hand', () => {
  const sent: string[] = [];
  const view = renderBoard(() => (
    <HeartsBoard
      position="hearts:1:play:0,0,0,0:0:2CTC4C9C5D6D:-"
      orientation="red"
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="spectator"
      onAction={(action) => sent.push(action)}
    />
  ));
  const visible = () =>
    Array.from(view.container.querySelectorAll('[data-card]'), (card) =>
      card.getAttribute('data-card')
    ).sort();
  expect(visible()).toEqual(['5D', '6D']);
  fireEvent.click(view.getByRole('button', { name: '1 · Review tricks' }));
  const winners = view.getByRole('toolbar', { name: 'Winning cards by trick' });
  expect(winners.querySelectorAll('button')).toHaveLength(1);
  expect(view.queryByRole('toolbar', { name: 'Your hand' })).toBeNull();
  fireEvent.click(byTestId('spectator-card-TC'));
  expect(visible()).toEqual(['2C', 'TC']);
  fireEvent.click(view.getByRole('button', { name: 'Back to table' }));
  expect(visible()).toEqual(['5D', '6D']);
  expect(view.queryByRole('toolbar')).toBeNull();
  expect(sent).toEqual([]);
});

for (const format of ['classic', 'spot'] as const) {
  test(`${format} review explains the led suit and counts only revealed penalties`, () => {
    const spot = format === 'spot';
    const sent: string[] = [];
    const view = renderBoard(() => (
      <HeartsBoard
        position={`hearts:1:play:0,0,0,0:0:2CTC4C9C5DQSADAH3H:-${spot ? ':spot' : ''}`}
        orientation="red"
        interactive={false}
        sound={false}
        syncKey={0}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        testId="points"
        onAction={(action) => sent.push(action)}
      />
    ));
    const press = (name: string) =>
      fireEvent.click(view.getByRole('button', { name: pile(name) }));
    const caption = () =>
      view.container.querySelector('[data-review-caption] p')?.textContent;
    press('Review tricks');
    const result = caption();
    expect(result).toContain('East won with A♦. Only diamonds can win.');
    expect(result).toContain(
      spot ? '39 points (Q♠ +25, A♥ +14)' : '14 points (Q♠ +13, A♥ +1)'
    );
    press('Replay trick');
    expect(caption()).toContain('West is ahead with 5♦. 0 points so far.');
    expect(caption()).not.toContain('Q♠');
    press('Next card');
    expect(caption()).toContain('West is ahead with 5♦.');
    expect(caption()).toContain(
      spot ? '25 points (Q♠ +25) so far' : '13 points (Q♠ +13) so far'
    );
    press('Next card');
    expect(caption()).toContain('East is ahead with A♦.');
    expect(caption()).not.toContain('A♥');
    press('Next card');
    expect(caption()).toBe(result);
    fireEvent.click(byTestId('points-card-TC'));
    expect(caption()).toContain(
      'West won with 10♣. Only clubs can win. 0 points.'
    );
    press('Back to table');
    expect(caption()).toBeUndefined();
    expect(byTestId('points-seat-blue-played').getAttribute('data-card')).toBe(
      '3H'
    );
    expect(sent).toEqual([]);
  });
}

const recordedBotPlays =
  '2C QC AS JS 2D QD QS AH 2S TS KH AC 2H QH KC AD 3C JD KS JH 4C TD KD TH 5C 9D 9S 9H 6C 8D 8S 8H 7C 7D 7S 7H 8C 6D 6S 6H 9C 5D 5S 5H TC 4D 4S 4H JC 3D 3S'.split(
    ' '
  );

test('review the last trick during the next pass and return to the live choices', () => {
  const actions = ['pass:white', ...recordedBotPlays, '3H+deal'];
  const [moves, setMoves] = createSignal(actions);
  let reads = 0;
  const history = () => {
    reads++;
    return heartsRules.moves('', '', moves());
  };
  const sent: string[] = [];
  const view = renderBoard(() => (
    <HeartsBoard
      position={heartsRules.replay(moves(), moves().length)}
      playedMoves={history()}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      setup={null}
      hand="2C3C4C5C"
      committed={[]}
      commitment={null}
      testId="boundary"
      onAction={(a) => sent.push(a)}
    />
  ));
  const press = (name: string) =>
    fireEvent.click(view.getByRole('button', { name: pile(name) }));
  fireEvent.click(byTestId('boundary-card-2C'));
  expect(byTestId('boundary-pass')).toBeDefined();
  press('Review deal 1');
  expect(view.queryByTestId('boundary-pass')).toBeNull();
  expect(view.container.textContent).toContain('Trick 13 of 13');
  expect(view.container.textContent).toContain('1 point (3♥ +1)');
  expect(view.getByRole('toolbar').querySelectorAll('button')).toHaveLength(13);
  press('Replay trick');
  expect(view.container.textContent).toContain('0 points so far');
  press('Back to table');
  expect(byTestId('boundary-pass')).toBeDefined();
  press('Review deal 1');
  setMoves([...actions, 'pass:black', '2C']);
  flush();
  expect(view.queryByText(/Trick 13 of 13/)).toBeNull();
  press('Review deal 1');
  const before = reads;
  setMoves((prev) => [...prev, '4C', '6C', '7C']);
  flush();
  press('Review tricks');
  expect(reads).toBe(before);
  expect(view.container.textContent).toContain('Trick 1 of 1');
  expect(sent).toEqual([]);
});

test('completed Spot matches expose the last deal only for verified public records', () => {
  const actions: string[] = [];
  for (let deal = 1; deal <= 7; deal++) {
    if (deal % 4 !== 0) actions.push('pass:white:spot');
    actions.push(
      ...recordedBotPlays,
      deal === 7 ? '3H' : deal % 4 === 3 ? '3H+deal:white' : '3H+deal'
    );
  }
  const position = heartsRules.replay(actions, actions.length);
  expect(decodeHearts(position)?.phase).toBe('done');
  const [moves, setMoves] = createSignal(actions.slice(0, -1));
  const view = renderBoard(() => (
    <HeartsBoard
      position={position}
      playedMoves={heartsRules.moves('', '', moves())}
      orientation="blue"
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="final"
      onAction={() => {
        throw new Error('unexpected play');
      }}
    />
  ));
  expect(
    view.queryByRole('button', { name: pile('Review deal 7') })
  ).toBeNull();
  setMoves(actions);
  flush();
  fireEvent.click(view.getByRole('button', { name: pile('Review deal 7') }));
  expect(view.container.textContent).toContain('Trick 13 of 13');
  expect(view.container.textContent).toContain('3 points (3♥ +3)');
  fireEvent.click(view.getByRole('button', { name: 'Back to table' }));
  expect(view.queryByRole('toolbar')).toBeNull();
});

test('review uses the displayed moves to recover claimed tricks and rejects a stale record', () => {
  const actions = [
    'pass:white',
    ...recordedBotPlays.slice(0, 44),
    'claim:TC4D4S4HJC3D3S3H+deal',
  ];
  const position = heartsRules.replay(actions, actions.length);
  const moves = heartsRules.moves(position, '', actions);
  const last = moves.at(-1);
  if (!last) throw new Error('Missing claim');
  const [record, update] = createSignal<typeof moves | undefined>(undefined);
  const view = renderBoard(() => (
    <HeartsBoard
      position={position}
      playedMoves={record()}
      orientation="blue"
      interactive={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="claim"
      onAction={() => {
        throw new Error('unexpected play');
      }}
    />
  ));
  const unavailable = () =>
    expect(
      view.queryByRole('button', { name: pile('Review deal 1') })
    ).toBeNull();
  unavailable();
  const earlier = moves.slice(0, -1);
  for (const invalid of [
    earlier,
    [...earlier, { label: last.label, before: last.before, after: last.after }],
    [...earlier, { ...last, action: 'claim:2C+deal' }],
  ]) {
    update(invalid);
    flush();
    unavailable();
  }
  update(moves);
  flush();
  fireEvent.click(view.getByRole('button', { name: pile('Review deal 1') }));
  expect(view.container.textContent).toContain('Trick 13 of 13');
  expect(view.container.textContent).toContain('1 point (3♥ +1)');
});
