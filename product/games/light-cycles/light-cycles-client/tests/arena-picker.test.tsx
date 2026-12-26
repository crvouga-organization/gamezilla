import { expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ArenaPicker } from '@product/light-cycles-client/light-cycles-variants.stories';
import { fireEvent, screen } from '@solidjs/testing-library';
import { renderInDevice } from './render-in-device';

test('the arena picker keeps the course and draws the selected riders', async () => {
  renderInDevice(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      {ArenaPicker.render()}
    </TaskContext>
  ));
  const arena = () => screen.getByTestId('game-session-option-arena');
  fireEvent.click(arena());
  fireEvent.click(
    await screen.findByTestId('game-session-option-arena-labyrinth')
  );
  for (const count of [3, 4, 2]) {
    fireEvent.click(screen.getByRole('radio', { name: String(count) }));
    expect(arena()).toHaveTextContent('Labyrinth');
    expect(arena().querySelectorAll('g[transform*="rotate("]')).toHaveLength(
      count
    );
    expect(Boolean(screen.queryByTestId('friend-device-local'))).toBe(
      count === 2
    );
  }
});
