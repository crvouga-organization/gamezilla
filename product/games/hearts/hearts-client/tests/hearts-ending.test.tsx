import { expect, test } from 'bun:test';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

const plays =
  '2C AC 3C 4C KC 5C 6C 7C QC 8C 9C TC JC 2D 3D 4D AD 5D 6D 7D KD 8D 9D TD QD JD 2S 3S AS 4S 5S 6S KS 7S 8S 9S QS TS JS 2H AH 3H 4H 5H TH 6H 7H 8H KH 9H QH'.split(
    ' '
  );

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
