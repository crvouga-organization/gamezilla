import { afterEach, expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { SokobanEditor } from '@product/sokoban-client/sokoban-editor';
import { sokobanSolver } from '@product/sokoban-shared/sokoban-game';
import { cleanup, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const board = (rows: readonly string[]) => JSON.stringify({ format: 1, rows });

// regression: sokoban-builder-jumps-while-checking
test('the note under the board stays in place while the solver checks each edit', async () => {
  const waiting: (() => void)[] = [];
  const remove = installActorHost(() => {
    const [caller, worker] = localPorts();
    waiting.push(() => actorEntry(sokobanSolver)(worker));
    return caller;
  });
  try {
    const [definition, edit] = createSignal(
      board(['######', '# $@.#', '#    #', '######'])
    );
    const view = renderWithI18n(() => (
      <ThemeProvider fixedLayout={{ width: 390, height: 757 }}>
        <SokobanEditor
          definition={definition()}
          disabled={false}
          onChange={edit}
        />
      </ThemeProvider>
    ));
    const note = view.getByTestId('sokoban-ready');
    expect(note.textContent).toBe(
      'Nothing to correct. Playtest the board to prove it.'
    );
    for (const answer of waiting.splice(0)) answer();
    await waitFor(() => expect(note.dataset['state']).toBe('solvable'));
    edit(board(['######', '#  @ #', '# $ .#', '######']));
    flush();
    expect(view.getByTestId('sokoban-ready')).toBe(note);
    expect(note.dataset['state']).toBe('inconclusive');
  } finally {
    remove();
  }
});
