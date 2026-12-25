import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SessionState } from '@platform/ui-semantic-client/semantic-session';
import { cleanup } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { CommandSpace } from '../src/game-action-bar/index';
import { MoveRecord, type RecordedMove } from '../src/game-command/index';

afterEach(cleanup);

const MOVES: readonly RecordedMove[] = [
  { ply: 1, label: 'e2', accessibleName: 'Move 1 · e2', testId: 'move-1' },
  { ply: 2, label: 'e8', accessibleName: 'Move 2 · e8', testId: 'move-2' },
];

test('a phone session move record keeps table layout when session readOnly toggles', async () => {
  const [readOnly, setReadOnly] = createSignal(false);
  renderWithI18n(() => (
    <SessionState
      value={{
        content: null,
        get readOnly() {
          return readOnly();
        },
      }}
    >
      <CommandSpace value={() => 390}>
        <MoveRecord
          source="session"
          moves={MOVES}
          current={2}
          onSelect={() => undefined}
        />
      </CommandSpace>
    </SessionState>
  ));

  const list = document.querySelector<HTMLElement>(
    '[data-component="GameMoveList"]'
  );
  expect(list?.getAttribute('data-layout')).toBe('table');

  setReadOnly(true);
  await Promise.resolve();
  expect(list?.getAttribute('data-layout')).toBe('table');

  setReadOnly(false);
  await Promise.resolve();
  expect(list?.getAttribute('data-layout')).toBe('table');
});
