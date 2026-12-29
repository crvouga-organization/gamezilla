import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import {
  GAME_SIDES,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import type { JSX } from '@solidjs/web';

export function gameSideOf(side: string): GameSide {
  return present(
    GAME_SIDES.find((known) => known === side),
    `the game side ${side}`
  );
}

export function renderBoard(
  ui: () => JSX.Element,
  layout = { width: 390, height: 844 },
  kv?: Kv,
  container?: HTMLElement
) {
  const { clock, timers } = createHarnessClock();
  const themed = () => (
    <TaskContext scope="content" viewport={layout}>
      {ui()}
    </TaskContext>
  );
  return renderWithI18n(
    () => (
      <ClockProvider clock={clock} timers={timers}>
        {kv === undefined ? (
          themed()
        ) : (
          <KvProvider value={kv}>{themed()}</KvProvider>
        )}
      </ClockProvider>
    ),
    { container }
  );
}
export function byTestId(testId: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`
  );
  if (element === null) throw new Error(`No element ${testId}`);
  return element;
}
