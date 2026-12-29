import { expect, test } from 'bun:test';
import { GameTurnPill } from '@product/game-ui-client/game-turn-pill';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

type Words = { readonly title: string; readonly detail: string | undefined };

function shownPill(first: Words) {
  const [words, setWords] = createSignal<Words>(first);
  const view = render(() => (
    <GameTurnPill
      live
      title={words().title}
      wording={words().title}
      detail={words().detail}
      detailWording={words().detail}
    />
  ));
  const lines = () => [
    ...view.container.querySelectorAll('[data-turn-pill-line]'),
  ];
  return {
    region: () => view.getByRole('status'),
    lines,
    say: (next: Words) => {
      const before = lines();
      setWords(next);
      flush();
      return lines().filter((line) => before.includes(line));
    },
  };
}

// regression: match-words-travel-when-a-match-ends
test('a headline that joins the second line never pushes words already read down', () => {
  const pill = shownPill({ title: '', detail: 'You offered a draw.' });
  const region = pill.region();

  const travelled = pill.say({
    title: 'The game was drawn',
    detail: 'Drawn by agreement.',
  });

  expect(travelled).toEqual([]);
  expect(pill.lines().map((line) => line.textContent)).toEqual([
    'The game was drawn',
    'Drawn by agreement.',
  ]);
  expect(pill.region()).toBe(region);
});

test('a second line that joins the headline never lifts the headline', () => {
  const pill = shownPill({ title: 'Your turn.', detail: undefined });

  expect(
    pill.say({ title: 'Your turn.', detail: 'The other player is away.' })
  ).toEqual([]);
  expect(pill.region().textContent).toBe('Your turn.The other player is away.');
});

test('both lines start at the same edge, so a longer second line never shifts the headline sideways', () => {
  const pill = shownPill({
    title: 'The game was drawn',
    detail: 'Drawn by agreement.',
  });
  expect(pill.region().classList.contains('text-start')).toBe(true);
  pill.say({ title: 'Your turn.', detail: undefined });
  expect(pill.region().classList.contains('text-start')).toBe(false);
});

test('words said again in the same wording stay where they are', () => {
  const pill = shownPill({ title: 'Your turn.', detail: 'Draw declined.' });
  const before = pill.lines();
  expect(pill.say({ title: 'Your turn.', detail: 'Draw declined.' })).toEqual(
    before
  );
});
