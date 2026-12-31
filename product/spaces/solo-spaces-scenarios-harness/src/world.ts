import type { Browser } from '@platform/browser-model-harness/browser';
import type { ModelPage } from '@platform/browser-model-harness/browser-page';
import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import type { SharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { Findings } from '@platform/storage-scenarios-harness/kept-contracts';
import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { SoloPage } from './page-script';
import { SPACES_KEY } from './page-script';

type Rule =
  | 'stays'
  | 'stopped'
  | 'name'
  | 'one place'
  | 'code'
  | 'answered'
  | 'views'
  | 'finishes'
  | 'works';

export type SoloApp = {
  readonly id: number;
  readonly page: ModelPage;
  readonly spaces: SoloPage;
  readonly calls: Set<string>;
};

export type Wish = {
  readonly what: 'start' | 'stop' | 'share' | { readonly title: string };
  readonly asked: number;
  answered: number;
  answeredAt: number | null;
  isDone: boolean;
};

export type SoloSpace = {
  readonly id: string;
  readonly wishes: Wish[];
  mayBeLost: boolean;
};

export type ServerSpace = { title: string | null; isStopped: boolean };

type KeptSpace = {
  readonly title: string | null;
  readonly stopped: boolean;
  readonly sharing: boolean;
};

export type SoloWorld = {
  readonly session: Session;
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly startPage: (page: ModelPage) => SoloPage;
  readonly tabs: readonly Tab<SoloApp>[];
  readonly load: (tab: Tab<SoloApp>) => void;
  readonly spaces: SoloSpace[];
  readonly server: Map<string, ServerSpace>;
  readonly network: { refusedAfterMs: number | null };
  readonly findings: Findings<Rule>;
  readonly tally: { pages: number; wishes: number; moments: number };
};

const isRecord = (value: unknown): value is Record<string, KeptSpace> =>
  typeof value === 'object' && value !== null;

export function keptSpaces({
  browser,
}: SoloWorld): ReadonlyMap<string, KeptSpace> {
  const text = browser.deviceArea.values().get(SPACES_KEY);
  if (text === undefined) return new Map();
  const record: unknown = JSON.parse(text);
  const [entries]: readonly unknown[] = Object.values(Object(record));
  return new Map(isRecord(entries) ? Object.entries(entries) : []);
}

const wasDone = ({ wishes }: SoloSpace, wished: 'start' | 'stop'): boolean =>
  wishes.some(({ what, isDone }) => what === wished && isDone);

export const isWaiting = ({ answeredAt }: Wish): boolean => answeredAt === null;

function possibleTitles({ wishes }: SoloSpace): readonly (string | null)[] {
  const names = wishes.flatMap((wish) =>
    typeof wish.what === 'object' ? [{ ...wish, title: wish.what.title }] : []
  );
  const last = Math.max(
    ...names.flatMap(({ isDone, asked }) => (isDone ? [asked] : [])),
    -1
  );
  const possible = names.filter(({ answered }) => answered > last);
  return [...(last < 0 ? [null] : []), ...possible.map(({ title }) => title)];
}

function judgeStop(
  { findings, server }: SoloWorld,
  space: SoloSpace,
  kept: KeptSpace | undefined
): void {
  if (!wasDone(space, 'stop')) return;
  const remote = server.get(space.id);
  if (remote?.isStopped ?? kept?.stopped === true) return;
  const where = remote === undefined ? 'here' : 'on the server';
  breakRule(findings, 'stopped', `${space.id} runs ${where}`);
}

function judgeSpace(
  world: SoloWorld,
  space: SoloSpace,
  kept: KeptSpace | undefined
): void {
  const { findings, server } = world;
  const { id } = space;
  const remote = server.get(id);
  const holder = kept ?? remote;
  if (holder === undefined) {
    breakRule(findings, 'stays', `${id} is neither here nor on the server`);
    return;
  }
  if (kept !== undefined && kept.sharing !== true && remote !== undefined)
    breakRule(findings, 'one place', `${id} is here and on the server`);
  judgeStop(world, space, kept);
  const titles = possibleTitles(space);
  if (!titles.includes(holder.title))
    breakRule(
      findings,
      'name',
      `${id} is called ${String(holder.title)}, not ${titles.join(' or ')}`
    );
}

export function judgeSolo(world: SoloWorld): void {
  const { findings, spaces, browser } = world;
  const kept = keptSpaces(world);
  for (const space of spaces)
    if (wasDone(space, 'start') && !space.mayBeLost)
      judgeSpace(world, space, kept.get(space.id));
  const [problem] = browser.problems;
  if (problem !== undefined) breakRule(findings, 'code', problem);
}

export function forgetUnsavedSpaces(world: SoloWorld): void {
  const { browser, spaces, session } = world;
  browser.deviceArea.loseUnsaved();
  const savedUntil = session.ports.clock.now() - browser.kind.savesAreasAfterMs;
  for (const space of spaces)
    space.mayBeLost ||= space.wishes.some(
      ({ answeredAt }) => answeredAt === null || answeredAt >= savedUntil
    );
}

export function forgetKeptSpaces(world: SoloWorld): void {
  const kept = keptSpaces(world);
  world.browser.deviceArea.evict();
  for (const space of world.spaces)
    space.mayBeLost ||= kept.has(space.id) || space.wishes.some(isWaiting);
}
