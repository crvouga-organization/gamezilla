import { afterEach, describe, expect, test } from 'bun:test';
import { ClockProvider, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { LIBRARY_COMPLAINTS } from '@platform/test-page-client/library-complaints';
import { RESTARTS } from '@platform/test-page-client/restarts';
import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { render } from '@solidjs/testing-library';
import { type Accessor, createEffect, createSignal, flush } from 'solid-js';

const COMPONENT_LIBRARY = Symbol.for('ui-sdk.devtools@1');
const DELAY_MS = 5_000;

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function hear(source: StrayErrors): string[] {
  const heard: string[] = [];
  stops.push(source.listen((error) => heard.push(String(error))));
  return heard;
}

type LibraryNews = Readonly<Record<'type' | 'message' | 'component', string>>;

type Ear = (news: LibraryNews) => void;

const isEar = (value: unknown): value is Ear => typeof value === 'function';

function earOfTheLibrary(): Ear | undefined {
  const library: unknown = Reflect.get(globalThis, COMPONENT_LIBRARY);
  if (typeof library !== 'object' || library === null) return undefined;
  const ear: unknown = Reflect.get(library, 'emit');
  return isEar(ear) ? ear : undefined;
}

function libraryTells(news: LibraryNews): void {
  const ear = earOfTheLibrary();
  if (ear === undefined) throw new Error('nobody listens to the library');
  ear(news);
}

describe('what the libraries that draw the page notice', () => {
  test('a changing value read where it will not update is heard, with its reason', () => {
    const heard = hear(LIBRARY_COMPLAINTS);
    const [open, setOpen] = createSignal(false);
    const [name, rename] = createSignal('Alice');
    const said: string[] = [];
    function Greeting() {
      createEffect(open, (isOpen) => {
        if (isOpen) said.push(name());
      });
      return null;
    }
    render(() => <Greeting />);
    expect(heard).toEqual([]);
    setOpen(true);
    flush();
    rename('Bob');
    flush();
    expect(said).toEqual(['Alice']);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain('STRICT_READ_UNTRACKED');
  });

  test('a warning of the component library is heard, other news of it is not', () => {
    const heard = hear(LIBRARY_COMPLAINTS);
    libraryTells({ type: 'mount', message: 'mounted', component: 'Dialog' });
    libraryTells({ type: 'warn', message: 'has no name', component: 'Dialog' });
    expect(heard).toEqual(['LibraryComplaint: Dialog reports: has no name']);
  });

  test('what is heard is not printed as well, everything else is', () => {
    const printed: unknown[] = [];
    const { warn } = console;
    console.warn = (text: unknown) => printed.push(text);
    try {
      const stop = LIBRARY_COMPLAINTS.listen(() => undefined);
      console.warn('[STRICT_READ_UNTRACKED] read outside', document.body);
      console.warn('the disk is almost full');
      stop();
      console.warn('[EFFECT_RELAY_TEAR] heard by nobody');
    } finally {
      console.warn = warn;
    }
    expect(printed).toEqual([
      'the disk is almost full',
      '[EFFECT_RELAY_TEAR] heard by nobody',
    ]);
  });

  test('nothing is heard any more once the listening stops', () => {
    const heard: unknown[] = [];
    LIBRARY_COMPLAINTS.listen((error) => heard.push(error))();
    expect(earOfTheLibrary()).toBeUndefined();
  });
});

type Alarm = (waiting: Accessor<boolean>, ring: () => void) => void;

const restarting: Alarm = (waiting, ring) => {
  const timers = useTimers();
  createEffect(waiting, (isWaiting) => {
    if (!isWaiting) return;
    const timer = timers.setTimeout(ring, DELAY_MS);
    return () => timers.clearTimeout(timer);
  });
};

const steady: Alarm = (waiting, ring) => {
  const timers = useTimers();
  createSteadyEffect(waiting, (isWaiting) => {
    if (!isWaiting) return;
    const timer = timers.setTimeout(ring, DELAY_MS);
    return () => timers.clearTimeout(timer);
  });
};

async function whileNewsArrives(useAlarm: Alarm) {
  const heard = hear(RESTARTS);
  const session = await virtualTimeRuntime().open(1);
  const { clock, timers } = session.ports;
  const [news, setNews] = createSignal(0);
  const [asked, ask] = createSignal(true);
  let rang = 0;
  function Bell() {
    useAlarm(
      () => {
        news();
        return asked();
      },
      () => {
        rang += 1;
      }
    );
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Bell />
    </ClockProvider>
  ));
  const pass = async (change: () => void) => {
    await session.advanceTime(DELAY_MS / 2);
    change();
    flush();
  };
  await pass(() => setNews(1));
  await pass(() => setNews(2));
  const calm = { heard: [...heard], rang };
  await pass(() => ask(false));
  await pass(() => ask(true));
  await pass(() => ask(false));
  await session.dispose();
  return { calm, heard };
}

describe('a timer that an effect starts over', () => {
  test('is heard when nothing it depends on has changed', async () => {
    const { calm } = await whileNewsArrives(restarting);
    expect(calm.rang).toBe(0);
    expect(calm.heard).toEqual([
      'RestartForNothing: A timer of 5000 ms starts again after 2500 ms although nothing it depends on has changed',
      'RestartForNothing: A timer of 5000 ms starts again after 2500 ms although nothing it depends on has changed',
    ]);
  });

  test('is no news when it was asked for again', async () => {
    const { calm, heard } = await whileNewsArrives(steady);
    expect(calm.rang).toBe(1);
    expect(heard).toEqual([]);
  });
});

type Reset = (
  subject: Accessor<string>,
  choose: (choice: string) => void
) => void;

function whatIsChosen(useReset: Reset) {
  const heard = hear(RESTARTS);
  const [news, setNews] = createSignal(0);
  const [subject, setSubject] = createSignal('first question');
  const [chosen, choose] = createSignal('nothing');
  function Question() {
    useReset(() => {
      news();
      return subject();
    }, choose);
    return null;
  }
  render(() => <Question />);
  flush();
  choose('an answer');
  flush();
  const change = (next: () => void) => {
    next();
    flush();
    return { chosen: chosen(), heard: [...heard] };
  };
  return {
    newsArrives: () => change(() => setNews((count) => count + 1)),
    anotherQuestion: () => change(() => setSubject('second question')),
  };
}

const clearsTheChoice: Reset = (subject, choose) => {
  createEffect(subject, () => {
    choose('nothing');
  });
};

const clearsTheChoiceOnce: Reset = (subject, choose) => {
  createSteadyEffect(subject, () => {
    choose('nothing');
  });
};

describe('an effect that runs again although nothing it looks at has changed', () => {
  test('is heard when it overwrites what a person chose', () => {
    const { newsArrives } = whatIsChosen(clearsTheChoice);
    const { chosen, heard } = newsArrives();
    expect(chosen).toBe('nothing');
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain('overwrites what the screen knows');
    expect(heard[0]).toContain('nothing');
    expect(newsArrives().heard).toHaveLength(1);
  });

  test('is no news when its subject changed', () => {
    const { anotherQuestion } = whatIsChosen(clearsTheChoice);
    expect(anotherQuestion()).toEqual({ chosen: 'nothing', heard: [] });
  });

  test('does not happen to a steady effect', () => {
    const { newsArrives, anotherQuestion } = whatIsChosen(clearsTheChoiceOnce);
    expect(newsArrives()).toEqual({ chosen: 'an answer', heard: [] });
    expect(anotherQuestion()).toEqual({ chosen: 'nothing', heard: [] });
  });
});
