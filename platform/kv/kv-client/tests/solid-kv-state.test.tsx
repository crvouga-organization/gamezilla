import { describe, expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  createKvState,
  KvProvider,
  useKvOptional,
} from '@platform/kv-client/solid';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { booleanKvCodec } from '@platform/kv-shared/kv-state-codec';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { render, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

const KEY = asKeyword('ui.prefs/test-flag');
const CODEC = booleanKvCodec(asKeyword('ui.prefs/value'));

type FakeKv = Kv & {
  readonly puts: KvRecord[];
  resolveGet: (record: KvRecord | null) => void;
};

function createFakeKv(): FakeKv {
  let resolveGet: (record: KvRecord | null) => void = () => undefined;
  const pending = new Promise<KvRecord | null>((resolve) => {
    resolveGet = resolve;
  });
  const puts: KvRecord[] = [];
  const kv: Kv = {
    get: () => pending,
    put: (_key, record) => {
      puts.push(record);
      return Promise.resolve();
    },
    zap: () => Promise.resolve(),
    tx: (fn) => fn(kv),
  };
  return Object.assign(kv, {
    puts,
    resolveGet: (r: KvRecord | null) => resolveGet(r),
  });
}

function Flag(): JSX.Element {
  const [flag, setFlag] = createKvState<boolean>({
    key: KEY,
    default: false,
    codec: CODEC,
  });
  return (
    <SampleAction run={() => setFlag((prev) => !prev)}>
      {flag() ? 'on' : 'off'}
    </SampleAction>
  );
}

function withClock(children: () => JSX.Element): JSX.Element {
  const { clock, timers } = createHarnessClock();
  return (
    <ClockProvider clock={clock} timers={timers}>
      {children()}
    </ClockProvider>
  );
}

function renderInClock(view: () => JSX.Element): void {
  render(() => withClock(view));
}

function renderWithKv(kv: Kv, view: () => JSX.Element): void {
  renderInClock(() => <KvProvider value={kv}>{view()}</KvProvider>);
}

describe('createKvState', () => {
  test('hydrates from kv and persists writes', async () => {
    const kv = createFakeKv();
    renderWithKv(kv, () => <Flag />);
    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('off');

    kv.resolveGet(CODEC.encode(true));
    await waitFor(() => expect(button).toHaveTextContent('on'));

    button.click();
    expect(button).toHaveTextContent('off');
    expect(kv.puts).toEqual([CODEC.encode(false)]);
  });

  test('a late hydrate cannot clobber a local write', async () => {
    const kv = createFakeKv();
    renderWithKv(kv, () => <Flag />);
    const button = screen.getByRole('button');
    button.click();
    expect(button).toHaveTextContent('on');
    kv.resolveGet(CODEC.encode(false));
    await Promise.resolve();
    await Promise.resolve();
    expect(button).toHaveTextContent('on');
  });
});

describe('createKvState', () => {
  test('onHydrated fires after the persisted read settles', async () => {
    const kv = createFakeKv();
    let hydrated = 0;
    function Flag(): JSX.Element {
      const [flag] = createKvState<boolean>({
        key: KEY,
        default: false,
        codec: CODEC,
        onHydrated: () => {
          hydrated += 1;
        },
      });
      return <Observation>{flag() ? 'on' : 'off'}</Observation>;
    }
    renderWithKv(kv, () => <Flag />);
    expect(hydrated).toBe(0);
    kv.resolveGet(CODEC.encode(true));
    await waitFor(() => expect(hydrated).toBe(1));
    expect(screen.getByText('on')).toBeTruthy();
  });

  test('onHydrated fires without a provider', async () => {
    let hydrated = 0;
    function Flag(): JSX.Element {
      createKvState<boolean>({
        key: KEY,
        default: false,
        codec: CODEC,
        onHydrated: () => {
          hydrated += 1;
        },
      });
      return null;
    }
    renderInClock(() => <Flag />);
    await waitFor(() => expect(hydrated).toBe(1));
  });
});

describe('createKvState', () => {
  test('falls back to in-memory state without a provider', () => {
    let ambient: Kv | undefined;
    function Probe(): JSX.Element {
      ambient = useKvOptional();
      return <Flag />;
    }
    renderInClock(() => <Probe />);
    expect(ambient).toBeUndefined();
    const button = screen.getByRole('button');
    button.click();
    expect(button).toHaveTextContent('on');
  });
});

describe('createKvState with a store that answers at once', () => {
  // regression: saved-settings-drawn-twice
  test('a saved value is there at the first draw and is not read again', async () => {
    const kv = Object.assign(createFakeKv(), {
      peek: () => CODEC.encode(true),
    });
    const read = spyOn(kv, 'get');
    let hydrated = 0;
    renderWithKv(kv, () => {
      createKvState<boolean>({
        key: KEY,
        default: false,
        codec: CODEC,
        onHydrated: () => {
          hydrated += 1;
        },
      });
      return <Flag />;
    });
    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('on');
    expect(read).not.toHaveBeenCalled();
    await waitFor(() => expect(hydrated).toBe(1));
    button.click();
    expect(button).toHaveTextContent('off');
    expect(kv.puts).toEqual([CODEC.encode(false)]);
  });

  test('nothing saved means the default, without a read', () => {
    const kv = Object.assign(createFakeKv(), { peek: () => null });
    const read = spyOn(kv, 'get');
    renderWithKv(kv, () => <Flag />);
    expect(screen.getByRole('button')).toHaveTextContent('off');
    expect(read).not.toHaveBeenCalled();
  });

  test.each([
    ['cannot tell yet', () => undefined],
    [
      'finds a broken record',
      () => {
        throw new Error('broken');
      },
    ],
  ])('a store that %s is read as before', async (_reason, peek) => {
    const kv = Object.assign(createFakeKv(), { peek });
    renderWithKv(kv, () => <Flag />);
    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('off');
    kv.resolveGet(CODEC.encode(true));
    await waitFor(() => expect(button).toHaveTextContent('on'));
  });
});
