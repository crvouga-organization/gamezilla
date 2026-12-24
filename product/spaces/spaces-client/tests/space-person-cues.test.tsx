import { afterEach, describe, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  FeedbackRecorder,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import {
  DEPARTURE_SETTLE_MS,
  useSpacePersonCues,
  watchPeople,
} from '@product/spaces-client/use-space-person-cues';

import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mountSpace(self: string) {
  const [people, writePeople] = createSignal<readonly string[]>([]);
  const [live, writeLive] = createSignal(false);
  const cues: UiCue[] = [];
  const time = createHarnessClock();
  function Probe() {
    useSpacePersonCues({ people, live, selfId: () => self });
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <FeedbackRecorder record={(cue) => cues.push(cue)}>
        <Probe />
      </FeedbackRecorder>
    </ClockProvider>
  ));
  return {
    cues,
    wait: (ms: number) => time.clock.advance(ms),
    inSpace: (ids: readonly string[]) => {
      writePeople(ids);
      flush();
    },
    live: (on: boolean) => {
      writeLive(on);
      flush();
    },
  };
}

describe("another person joining or leaving the space Alice's app has open", () => {
  test('is heard when they join after the roster was first read', () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['alice']);
    expect(space.cues).toEqual([]);
    space.inSpace(['alice', 'bob']);
    expect(space.cues).toEqual(['space-person-joined']);
  });

  test('is heard when they leave', () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['alice', 'bob']);
    space.inSpace(['alice']);
    space.wait(DEPARTURE_SETTLE_MS);
    expect(space.cues).toEqual(['space-person-left']);
  });

  test('is never heard for the roster as first read', () => {
    const space = mountSpace('alice');
    space.inSpace(['alice', 'bob', 'carol']);
    expect(space.cues).toEqual([]);
    space.live(true);
    expect(space.cues).toEqual([]);
    space.inSpace(['alice', 'bob', 'carol']);
    expect(space.cues).toEqual([]);
  });

  test("is never heard for Alice's own arrival after the host was first read", () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['bob']);
    space.inSpace(['bob', 'alice']);
    expect(space.cues).toEqual([]);
  });

  test('is never heard for a roster that is still empty when the room goes live', () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace([]);
    space.inSpace(['bob', 'alice']);
    expect(space.cues).toEqual([]);
  });

  test('is never heard while the room is not live, only what changed once it is', () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['alice', 'bob']);
    space.live(false);
    space.inSpace(['alice']);
    expect(space.cues).toEqual([]);
    space.live(true);
    space.wait(DEPARTURE_SETTLE_MS);
    expect(space.cues).toEqual(['space-person-left']);
  });

  test("is not heard again for one person's other device", () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['alice', 'bob']);
    space.inSpace(['alice', 'bob', 'alice']);
    space.wait(DEPARTURE_SETTLE_MS);
    expect(space.cues).toEqual([]);
  });
});

describe('a connection that drops while someone joins or leaves', () => {
  test('is not heard when their connection drops and comes straight back', () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['alice', 'bob']);
    space.inSpace(['alice']);
    space.wait(DEPARTURE_SETTLE_MS - 1);
    space.inSpace(['alice', 'bob']);
    space.wait(DEPARTURE_SETTLE_MS);
    expect(space.cues).toEqual([]);
  });

  test('is heard leaving once when they reconnect on the way out', () => {
    const space = mountSpace('alice');
    space.live(true);
    space.inSpace(['alice', 'bob']);
    space.inSpace(['alice']);
    space.inSpace(['alice', 'bob']);
    space.inSpace(['alice']);
    space.wait(DEPARTURE_SETTLE_MS);
    expect(space.cues).toEqual(['space-person-left']);
  });
});

describe('what a roster change means for the ear', () => {
  test('tells joiners from leavers and ignores the viewer', () => {
    const reading = { live: true, selfId: 'alice' };
    expect(
      watchPeople(undefined, { ...reading, ids: ['alice', 'bob'] })
    ).toEqual({ known: new Set(['bob']), joined: [], left: [] });
    expect(
      watchPeople(new Set(['bob']), { ...reading, ids: ['alice', 'carol'] })
    ).toEqual({ known: new Set(['carol']), joined: ['carol'], left: ['bob'] });
    expect(
      watchPeople(new Set(['bob']), { ...reading, live: false, ids: [] })
    ).toEqual({ known: new Set(['bob']), joined: [], left: [] });
  });
});
