import { expect, test } from 'bun:test';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { scorebook } from '@product/hearts-client/hearts-scorebook';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

const plays =
  '2C AC 3C 4C KC 5C 6C 7C QC 8C 9C TC JC 2D 3D 4D AD 5D 6D 7D KD 8D 9D TD QD JD 2S 3S AS 4S 5S 6S KS 7S 8S 9S QS TS JS 2H AH 3H 4H 5H TH 6H 7H 8H KH 9H QH'.split(
    ' '
  );

const earlyMoon = plays.map((card) =>
  card === 'AH' ? 'TH' : card === 'TH' ? 'AH' : card
);

function reviewed(actions: readonly string[]) {
  return heartsRules.moves('', '', actions);
}

test('the scorebook opens only the exact verified deal and never sends a card', () => {
  const moves = reviewed(['pass:white', ...earlyMoon, 'JH+deal']);
  const [history, show] = createSignal(moves);
  const [position, setPosition] = createSignal(heartsRules.initial());
  const sent: string[] = [];
  const view = renderBoard(() => (
    <HeartsBoard
      position={position()}
      playedMoves={history()}
      replayMoves={moves}
      replay
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="scorebook"
      onAction={(action) => sent.push(action)}
    />
  ));
  const link = () =>
    view.container.querySelector<HTMLButtonElement>(
      '[data-hearts-review-trick]'
    );
  const caption = () => view.container.querySelector('[data-review-caption] p');
  const after = moves.at(-1)?.after;
  if (!after) throw new Error('Missing the scored deal');
  expect(link()).toBeNull();
  setPosition(after);
  show(
    moves.map((move, index) => (index === 3 ? { ...move, action: '' } : move))
  );
  flush();
  expect(link()).toBeNull();
  show(moves);
  flush();
  const action = link();
  if (!action) throw new Error('Missing scorebook action');
  expect(action.textContent).toBe('Review trick 11');
  fireEvent.click(action);
  expect(caption()?.textContent).toContain('Trick 11 of 13');
  expect(caption()?.textContent).toContain('South played Five of hearts');
  expect(link()).toBeNull();
  fireEvent.click(view.getByRole('button', { name: 'Back to table' }));
  expect(caption()).toBeNull();
  const reopen = link();
  if (!reopen) throw new Error('Missing scorebook action after return');
  fireEvent.click(reopen);
  expect(caption()?.textContent).toContain('Trick 11 of 13');
  setPosition(heartsRules.initial());
  flush();
  expect(caption()).toBeNull();
  expect(link()).toBeNull();
  expect(sent).toEqual([]);
});

for (const [pass, cost, shot] of [
  ['pass:white', 4, 'moon'],
  ['pass:white:spot', 28, 'moon'],
  ['pass:white:sun', 4, 'sun'],
  ['pass:white:jd.mchoice', 4, 'moon'],
] as const) {
  test(`${pass} shows a proven defense before the two-card ending`, () => {
    const end = pass.endsWith('mchoice')
      ? ['JH', 'moon:sub+deal']
      : ['JH+deal'];
    const moves = reviewed([pass, ...earlyMoon, ...end]);
    const note = scorebook(moves, 'white', undefined, moves)?.rows[0]?.note;
    expect(note).toBe(
      `Trick 11 · South played 5♥ last. J♥ would take ${cost} penalty points and stop West’s ${shot}.`
    );
    expect(scorebook(moves, 'black', undefined, moves)?.rows[0]?.note).toBe(
      'You swept the points.'
    );
    expect(scorebook(moves, 'red', undefined, moves)?.rows[0]?.note).toBe(
      `West shot the ${shot}.`
    );
  });
}

test('winning the first penalties cannot yet guarantee that a sweep is impossible', () => {
  const moves = reviewed([
    'pass:white',
    ...earlyMoon.slice(0, 28),
    ...'AS 5S 6S 7S JS 8S 9S TS QS 2H 3H 4S AH 4H 5H 6H KH 7H 8H 9H QH TH JH KS+deal'.split(
      ' '
    ),
  ]);
  expect(scorebook(moves, 'white', undefined, moves)?.rows[0]?.note).toBe(
    'West shot the moon.'
  );
});

test('redacted plays, reneges and claims give no defense advice', () => {
  const illegal = earlyMoon.map((card) =>
    card === '5C' ? '2D' : card === '2D' ? '5C' : card
  );
  const complete = reviewed(['pass:white', ...earlyMoon, 'JH+deal']);
  const incomplete = complete.filter((_, index) => index < 5 || index > 8);
  const redacted = complete.map((move, index) =>
    index === 3 ? { ...move, action: '' } : move
  );
  const claim = reviewed([
    'pass:white',
    ...earlyMoon.slice(0, 44),
    'claim:AH6H7H8HKH9HQHJH+deal',
  ]);
  for (const moves of [
    incomplete,
    redacted,
    claim,
    reviewed(['pass:white', ...illegal, 'JH+deal']),
  ]) {
    expect(scorebook(moves, 'white', undefined, moves)?.rows[0]?.note).toBe(
      'West shot the moon.'
    );
  }
});

test('only the displayed history can reveal a defense, without consulting private passes', () => {
  const moves = reviewed(['pass:white', ...earlyMoon, 'JH+deal']);
  const [replay, setReplay] = createSignal(false);
  const [through, setThrough] = createSignal(moves.length);
  const [player, setPlayer] = createSignal<string | undefined>(' ');
  const sent: string[] = [];
  const view = renderBoard(() => (
    <HeartsBoard
      position={moves[through() - 1]?.after ?? heartsRules.initial()}
      replay={replay()}
      playedMoves={moves.slice(0, through())}
      replayMoves={moves}
      seats={[{ side: 'black', name: player() }]}
      privateChoices={[
        { side: 'black', ply: 0, hand: 'KDJSKC', commitment: 'KDJSKC' },
      ]}
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="review"
      onAction={(action) => sent.push(action)}
    />
  ));
  const book = () => view.container.querySelector('table')?.textContent;
  expect(book()).not.toContain('J♥');
  setThrough(moves.length - 1);
  setReplay(true);
  flush();
  expect(book()).not.toContain('J♥');
  setThrough(moves.length);
  flush();
  expect(book()).toContain(
    'Trick 11 · South played 5♥ last. J♥ would take 4 penalty points'
  );
  expect(book()).not.toContain('You passed');
  expect(book()).not.toContain('King of diamonds');
  const name = 'a long public name with no account identifier';
  setPlayer(name);
  flush();
  expect(
    view.getByRole('columnheader', { name, hidden: true })
  ).toBeInTheDocument();
  expect(book()).toContain(`stop ${name}’s moon`);
  setPlayer(undefined);
  flush();
  expect(book()).not.toContain(name);
  expect(book()).toContain('stop West’s moon');
  expect(sent).toEqual([]);
});

function mount(actions: string[]) {
  const [moves, update] = createSignal(actions);
  const sent: string[] = [];
  const view = renderBoard(() => (
    <HeartsBoard
      position={heartsRules.replay(moves(), moves().length)}
      playedMoves={heartsRules.moves('', '', moves())}
      orientation="red"
      interactive
      sound={false}
      syncKey={0}
      setup={null}
      hand="2S4S7SQS"
      committed={[]}
      commitment={null}
      testId="review"
      onAction={(action) => sent.push(action)}
    />
  ));
  return {
    view,
    sent,
    advance: (more: string[]) => {
      update([...moves(), ...more]);
      flush();
    },
    press: (name: string) =>
      fireEvent.click(
        view.getByRole('button', { name: new RegExp(`(^|· )${name}$`) })
      ),
    card: (id: string) => fireEvent.click(byTestId('review-card-' + id)),
    caption: () =>
      view.container.querySelector('[data-review-caption] p')?.textContent,
  };
}

for (const spot of [false, true]) {
  test(`${spot ? 'Spot' : 'Classic'} practice compares a moon with a block and never submits a card`, () => {
    const pass = spot ? 'pass:white:spot' : 'pass:white';
    const { view, sent, press, card, caption, advance } = mount([
      pass,
      ...plays,
      'JH+deal',
    ]);
    card('QS');
    press('Review deal 1');
    press('Practice ending');
    expect(
      view
        .getByRole('toolbar', { name: 'Practice choices' })
        .querySelectorAll('button')
    ).toHaveLength(2);
    expect(caption()).toContain('Play last on trick 12 as South');
    expect(caption()).toContain('West K♥, North 9♥, East Q♥');
    expect(caption()).not.toContain('shoots');
    expect(view.queryByTestId('review-card-QS')).toBeNull();
    expect(
      view.container.querySelectorAll('[data-filled="true"]')
    ).toHaveLength(3);
    card('8H');
    expect(caption()).toContain('West shoots the moon and scores 0');
    expect(caption()).toContain(spot ? '8♥ +129 · J♥ +34' : '8♥ +26 · J♥ +4');
    expect(byTestId('review-seat-black').textContent).toContain('This deal +0');
    expect(byTestId('review-seat-white').textContent).toContain(
      spot ? 'This deal +129' : 'This deal +26'
    );
    card('JH');
    expect(caption()).toContain('Lower deal score');
    expect(caption()).toContain(spot ? 'South 34 points' : 'South 4 points');
    expect(byTestId('review-seat-white').textContent).toContain(
      spot ? 'This deal +34' : 'This deal +4'
    );
    expect(caption()).toContain('Played in the deal — 8♥');
    expect(byTestId('review-seat-white-played').getAttribute('data-card')).toBe(
      '8H'
    );
    press('Try again');
    expect(caption()).toContain('Which card');
    press('Back to review');
    expect(caption()).toContain('Trick 13 of 13');
    press('Practice ending');
    expect(caption()).toContain('Which card');
    press('Back to table');
    expect(byTestId('review-card-QS').getAttribute('aria-pressed')).toBe(
      'true'
    );
    press('Review deal 1');
    press('Practice ending');
    advance([pass, '2C', 'AC', '3C', '4C']);
    expect(
      view.queryByRole('toolbar', { name: 'Practice choices' })
    ).toBeNull();
    press('Review tricks');
    expect(view.queryByTestId('review-ending')).toBeNull();
    expect(sent).toEqual([]);
  });
}

test('a partial deal and a public replay with an illegal discard offer no ending', () => {
  const invalid = [...plays];
  invalid[2] = '2D';
  invalid[13] = '3C';
  const { view, press, advance } = mount(['pass:white', ...invalid]);
  press('Review tricks');
  expect(view.queryByTestId('review-ending')).toBeNull();
  advance(['JH+deal']);
  press('Review deal 1');
  expect(view.queryByTestId('review-ending')).toBeNull();
});

test('a moon choice settles a complete deal for review from the displayed moves', () => {
  const { press, caption, sent, card } = mount([
    'pass:white:jd.mchoice',
    ...plays,
    'JH',
    'moon:sub+deal',
  ]);
  press('Review deal 1');
  expect(caption()).toContain('Trick 13 of 13');
  press('Practice ending');
  card('8H');
  expect(caption()).toContain('West shoots the moon and scores -36');
  expect(byTestId('review-seat-black').textContent).toContain('This deal -36');
  expect(caption()).toContain('8♥ +0 · J♥ +4');
  press('Back to table');
  expect(sent).toEqual([]);
});
