import { afterEach, expect, test } from 'bun:test';
import type { FramePort } from '@platform/clock-client/solid';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

const CHOICES = { ...HOST_CHOICES, bots: false };

function counted(id: string, label: string): GameOptionGroup<JSX.Element> {
  return {
    kind: 'count',
    id,
    label: () => label,
    min: 1,
    max: 5,
    default: 3,
    read: () => 3,
    encode: (value) => `${id}:${String(value)}`,
  };
}

function openSetupPage() {
  const waiting = new Map<number, (at: number) => void>();
  let ids = 0;
  let nowMs = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    monotonicNow: () => {
      nowMs += 9;
      return nowMs;
    },
    request: (run) => {
      ids += 1;
      waiting.set(ids, run);
      return ids;
    },
    cancel: (id) => {
      waiting.delete(id);
    },
  };
  const { clock } = mountFrame(
    () =>
      setupProps({
        phase: 'none',
        canCreate: true,
        entry: { clock: true, local: true, levels: [] },
        setup: hostSetup({
          seats: [
            setupSeat(
              'white',
              { kind: 'person', person: 'avery-id' },
              'avery',
              { host: true, own: true, ready: true, choices: CHOICES }
            ),
            setupSeat('black', { kind: 'open' }, '', { choices: CHOICES }),
          ],
          options: {
            players: null,
            groups: [counted('rounds', 'Rounds'), counted('walls', 'Walls')],
            position: 'fixture',
            editable: true,
            clock: { minutes: 0, increment: 0 },
          },
        }),
      }),
    390,
    'vs-human',
    { access: 'active', frame }
  );
  return () => {
    const due = [...waiting.values()];
    waiting.clear();
    for (const run of due) run(0);
    clock.advance(0);
    flush();
  };
}

const PARTS = ['Open seat', 'Play on', 'Time control', 'Rounds', 'Walls'];

function drawn(): readonly string[] {
  const text = document.body.textContent ?? '';
  return PARTS.filter((part) => text.includes(part));
}

// regression: setup-page-freezes-while-it-opens
test('the setup page shows its seats first and its settings one after the other', () => {
  const paint = openSetupPage();
  const steps: (readonly string[])[] = [];
  for (let turn = 0; turn < 8 && drawn().length < PARTS.length; turn += 1) {
    paint();
    if (drawn().length > (steps.at(-1)?.length ?? 0)) steps.push(drawn());
  }
  expect(steps).toEqual([
    ['Open seat'],
    ['Open seat', 'Play on', 'Time control'],
    ['Open seat', 'Play on', 'Time control', 'Rounds'],
    PARTS,
  ]);
});
