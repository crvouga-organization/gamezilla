import { expect, test } from 'bun:test';
import { InTurn } from '@platform/clock-client/in-turn';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

function openPage(
  content: (spend: (ms: number) => void) => JSX.Element,
  synchronizedWithPaint = true
) {
  const harness = createHarnessClock();
  const waiting = new Map<number, (at: number) => void>();
  let ids = 0;
  let nowMs = 0;
  const frame: FramePort = {
    synchronizedWithPaint,
    monotonicNow: () => nowMs,
    request: (cb) => {
      ids += 1;
      waiting.set(ids, cb);
      return ids;
    },
    cancel: (id) => {
      waiting.delete(id);
    },
  };
  const view = render(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={frame}>
      {content((ms) => {
        nowMs += ms;
      })}
    </ClockProvider>
  ));
  return {
    shown: () => view.container.textContent,
    marks: () => [...view.container.querySelectorAll('[data-in-turn]')],
    waiting: () => waiting.size,
    paint: () => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run(0);
      harness.clock.advance(0);
      flush();
    },
    close: () => view.unmount(),
  };
}

function Part(props: {
  readonly name: string;
  readonly cost: number;
  readonly spend: (ms: number) => void;
}): JSX.Element {
  props.spend(props.cost);
  return <Observation>{props.name}</Observation>;
}

test('parts come from top to bottom, as many after each paint as fit', () => {
  const page = openPage((spend) => (
    <>
      <Observation>title </Observation>
      <InTurn>
        <Part name="long " cost={12} spend={spend} />
      </InTurn>
      <InTurn>
        <Part name="short " cost={2} spend={spend} />
      </InTurn>
      <InTurn>
        <Part name="last" cost={2} spend={spend} />
      </InTurn>
    </>
  ));
  expect(page.shown()).toBe('title ');
  page.paint();
  expect(page.shown()).toBe('title long ');
  page.paint();
  expect(page.shown()).toBe('title long short last');
  page.close();
});

test('an unseen mark says that a part will come', () => {
  const page = openPage(() => (
    <InTurn>
      <Observation>seats</Observation>
    </InTurn>
  ));
  expect(page.marks().map((mark) => mark.hasAttribute('hidden'))).toEqual([
    true,
  ]);
  page.paint();
  expect(page.marks()).toEqual([]);
  expect(page.shown()).toBe('seats');
  page.close();
});

test('a part that is needed at once does not wait for the paint', () => {
  const [now, setNow] = createSignal(false);
  const page = openPage(() => (
    <InTurn now={now()}>
      <Observation>commands</Observation>
    </InTurn>
  ));
  expect(page.shown()).toBe('');
  setNow(true);
  flush();
  expect(page.shown()).toBe('commands');
  page.close();
});

test('where nothing is painted every part is there at once', () => {
  const page = openPage(
    () => (
      <InTurn>
        <Observation>rules</Observation>
      </InTurn>
    ),
    false
  );
  expect(page.shown()).toBe('rules');
  page.close();
});

test('a page that closes leaves no part waiting', () => {
  const page = openPage(() => (
    <InTurn>
      <Observation>rules</Observation>
    </InTurn>
  ));
  expect(page.waiting()).toBe(1);
  page.close();
  expect(page.waiting()).toBe(0);
});
