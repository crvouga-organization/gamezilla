import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { GameReadingsProvider, useBoardReader } from '../src/game-clock';
import { TimeLeft } from '../src/participants';

test('board reads both clocks on demand and warns once across ticks and turn changes', () => {
  const [time, setTime] = createSignal('0:11');
  const [running, setRunning] = createSignal(true);
  const lines: string[] = [];
  function Read() {
    const reader = useBoardReader();
    return (
      <button type="button" onClick={() => lines.push(reader.clocks())}>
        Read clocks
      </button>
    );
  }
  const view = renderWithI18n(() => (
    <GameReadingsProvider>
      <Read />
      <TimeLeft
        scope="session"
        name="White"
        side="white"
        remaining={time()}
        running={running()}
      />
      <TimeLeft
        scope="session"
        name="Black"
        side="black"
        remaining="1:02"
        running={!running()}
      />
    </GameReadingsProvider>
  ));
  try {
    const heard = () =>
      screen
        .getAllByRole('status')
        .map((node) => node.textContent)
        .join('');
    expect(heard()).toBe('');
    setTime('0:10');
    flush();
    expect(heard()).toBe('White has ten seconds or less.');
    setTime('0:09');
    flush();
    expect(heard()).toBe('White has ten seconds or less.');
    fireEvent.click(screen.getByRole('button'));
    expect(lines).toEqual(['White 0:09. Black 1:02.']);
    setRunning(false);
    flush();
    setRunning(true);
    flush();
    expect(heard()).toBe('');
  } finally {
    view.unmount();
  }
});
