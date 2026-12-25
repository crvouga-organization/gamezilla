import type { JsonValue } from '@platform/test-runtime-shared/json';

export const ENGINES = ['chromium', 'firefox', 'webkit'] as const;

export type EngineName = (typeof ENGINES)[number];

export type ContractTab = {
  readonly ask: (
    step: string,
    ...args: readonly JsonValue[]
  ) => Promise<JsonValue>;
  readonly reload: () => Promise<void>;
  readonly leave: () => Promise<void>;
  readonly comeBack: () => Promise<void>;
  readonly close: () => Promise<void>;
  readonly crash: () => Promise<void>;
  readonly hide: () => Promise<void>;
  readonly show: () => Promise<void>;
  readonly freeze: () => Promise<void>;
  readonly thaw: () => Promise<void>;
};

export type ContractBrowser = {
  readonly open: (how?: {
    readonly hasStorage: boolean;
  }) => Promise<ContractTab>;
  readonly pause: (ms: number) => Promise<void>;
  readonly restart: (how: 'closed' | 'killed') => Promise<void>;
};

type Difference = {
  readonly expected: JsonValue;
  readonly or?: JsonValue;
  readonly because: string;
};

export type ContractCase = {
  readonly id: string;
  readonly capability: 'storage' | 'files' | 'coordination' | 'lifecycle';
  readonly says: string;
  readonly basis: string;
  readonly play: (browser: ContractBrowser) => Promise<JsonValue>;
  readonly expected: JsonValue;
  readonly differs?: Partial<Readonly<Record<EngineName, Difference>>>;
  readonly cannot?: Partial<Readonly<Record<EngineName, string>>>;
  readonly restarts?: boolean;
};

export function answersOf(
  { expected, differs }: ContractCase,
  engine: EngineName
): readonly JsonValue[] {
  const difference = differs?.[engine];
  if (difference === undefined) return [expected];
  return difference.or === undefined
    ? [difference.expected]
    : [difference.expected, difference.or];
}

const PATIENCE = 150;
const PAUSE_MS = 20;

export async function hears(
  browser: ContractBrowser,
  tab: ContractTab,
  count: number
): Promise<JsonValue[]> {
  const heard: JsonValue[] = [];
  for (let tries = 0; tries < PATIENCE && heard.length < count; tries += 1) {
    const news = await tab.ask('heard');
    if (Array.isArray(news)) heard.push(...news);
    if (heard.length < count) await browser.pause(PAUSE_MS);
  }
  return heard;
}

export async function becomes(
  browser: ContractBrowser,
  read: () => Promise<JsonValue>,
  wanted: JsonValue
): Promise<JsonValue> {
  const goal = JSON.stringify(wanted);
  for (let tries = 0; tries < PATIENCE; tries += 1) {
    if (JSON.stringify(await read()) === goal) return wanted;
    await browser.pause(PAUSE_MS);
  }
  return read();
}

const ARRIVALS = /^(?:shown|restored)$/u;
const RETURN_TRIES = 500;
const AFTER_A_RETURN_MS = 1_000;

export async function journalAfterReturn(
  browser: ContractBrowser,
  { left, other }: { readonly left: ContractTab; readonly other: ContractTab }
): Promise<readonly string[]> {
  const read = async () => String(await other.ask('journal')).split(',');
  const arrivals = async () =>
    (await read()).filter((what) => ARRIVALS.test(what)).length;
  const before = await arrivals();
  await left.comeBack();
  for (let tries = 0; tries < RETURN_TRIES; tries += 1) {
    if ((await arrivals()) > before) {
      await browser.pause(AFTER_A_RETURN_MS);
      return read();
    }
    await browser.pause(PAUSE_MS);
  }
  throw new Error('the page never came back');
}

export async function quiet(
  browser: ContractBrowser,
  tab: ContractTab
): Promise<JsonValue> {
  await browser.pause(150);
  return tab.ask('heard');
}
