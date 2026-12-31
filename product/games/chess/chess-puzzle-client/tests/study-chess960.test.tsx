import { expect, test } from 'bun:test';
import { controls } from './study-view';

const BEFORE_CASTLING =
  'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w HAha - 0 9 960:518';

const RETRY = {
  position: BEFORE_CASTLING,
  actions: ['e1h1'],
  title: 'Retry move 17',
  explanation: '',
};

test('a Chess960 game position is studied by Chess960 rules, castling included', async () => {
  const { view, click } = controls(undefined, { position: BEFORE_CASTLING });
  try {
    await view.findByTestId('study-lines');
    expect(view.getByRole('heading', { name: 'Chess960' })).toBeVisible();
    click('Castle kingside');
    expect(view.getByText('Black to move')).toBeVisible();
    click('Undo move');
    expect(view.getByText('White to move')).toBeVisible();
  } finally {
    view.unmount();
  }
});

test('a Chess960 mistake is studied on the board, not offered as a line to retry', async () => {
  const { view, details } = controls(undefined, {
    position: BEFORE_CASTLING,
    exercises: [RETRY],
  });
  try {
    await details();
    expect(view.queryByText('Retry move 17')).toBeNull();
    expect(view.getByText('Castle queenside')).toBeVisible();
  } finally {
    view.unmount();
  }
});
