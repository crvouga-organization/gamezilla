import { afterEach, expect, test } from 'bun:test';
import {
  type SeatsNoteDue,
  useSendSeatsNote,
} from '@libs/game-session-client-ts/use-send-seats-note';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function due(game: string, leads: boolean): SeatsNoteDue {
  return {
    note: {
      spaceId: 'space',
      gameSessionId: game,
      people: ['ada', 'ben'],
      underWay: true,
    },
    leads,
  };
}

function mount(first: SeatsNoteDue | null) {
  const time = createHarnessClock();
  const sent: string[] = [];
  const [latest, setLatest] = createSignal(first);
  const finish = observeSolidDiagnostics();
  function Probe(): null {
    useSendSeatsNote(latest, (note) => sent.push(note.gameSessionId));
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Probe />
    </ClockProvider>
  ));
  flush();
  return {
    sent,
    finish,
    leave: view.unmount,
    wait: time.clock.advance,
    show(next: SeatsNoteDue | null) {
      setLatest(next);
      flush();
    },
  };
}

test('the person who leads the table notes the seats at once and only once', () => {
  const table = mount(due('first', true));
  expect(table.sent).toEqual(['first']);
  table.show(null);
  table.show(due('first', true));
  table.wait(5_000);
  expect(table.sent).toEqual(['first']);
  table.finish();
});

test('a newer game replaces the note somebody else was still waiting to send', () => {
  const table = mount(due('first', false));
  table.wait(1_000);
  table.show(due('second', false));
  table.wait(1_000);
  expect(table.sent).toEqual([]);
  table.wait(1_000);
  expect(table.sent).toEqual(['second']);
  table.finish();
});

test('moves that leave the seats alone do not put the note off', () => {
  const table = mount(due('first', false));
  table.wait(1_000);
  table.show(due('first', false));
  table.wait(600);
  expect(table.sent).toEqual(['first']);
  table.finish();
});

test('leaving the table drops a note that was still waiting', () => {
  const table = mount(due('first', false));
  table.leave();
  table.wait(5_000);
  expect(table.sent).toEqual([]);
  table.finish();
});
