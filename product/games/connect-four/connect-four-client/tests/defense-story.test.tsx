import { expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { Loading } from 'solid-js';
import meta, { PopOutDefense } from '../src/connect-four-variants.stories';
import { renderOnDevice, settled } from './render';

test('Pop Out advice walks through the threat, column and playable defense on a phone', async () => {
  const view = renderOnDevice({}, () => (
    <Loading fallback={null}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        {PopOutDefense.render({ ...meta.args, ...PopOutDefense.args })}
      </TaskContext>
    </Loading>
  ));
  try {
    expect(await view.findByText(/They can win with a pop/)).toBeVisible();
    const ask = () => view.getByRole('button', { name: 'Hint' }).click();
    const pop = view.getByTestId('game-session-board-pop');
    const column = view.getByTestId('game-session-board-column-2');
    expect(pop).toHaveAttribute('aria-pressed', 'false');
    ask();
    await settled();
    expect(view.getByText(/Would you drop or pop there/)).toBeVisible();
    expect(pop).toHaveAttribute('aria-pressed', 'false');
    expect(column.getAttribute('aria-label')).not.toContain('Suggested');
    ask();
    await settled();
    expect(
      view.getByText(/If they pop column 4 now, you win the round/)
    ).toBeVisible();
    expect(pop).toHaveAttribute('aria-pressed', 'true');
    expect(column).toHaveAccessibleName(
      /Suggested move.*Pop bottom disc from column 2/
    );
    view.getByTestId('game-session-board-drop').click();
    await settled();
    expect(column.getAttribute('aria-label')).not.toContain('Suggested');
  } finally {
    view.unmount();
  }
});
