import type { Findings } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import { breakRule } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import type { Browser } from '@pkgs/browser-model-harness-ts/browser';
import type { ModelPage } from '@pkgs/browser-model-harness-ts/browser-page';
import type { Tab } from '@pkgs/browser-model-harness-ts/browser-tabs';
import type { SharedWorkers } from '@pkgs/browser-model-harness-ts/browser-workers';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { DevicePage } from './page-script';
import { NOTES_KEY, notesIn, PERSON_KEY } from './page-script';

export const TABS = 3;

type Rule =
  | 'notes stay'
  | 'once'
  | 'person stays'
  | 'code'
  | 'answered'
  | 'views'
  | 'hands over'
  | 'uploads'
  | 'works';

export type DeviceApp = {
  readonly id: number;
  readonly page: ModelPage;
  readonly device: DevicePage;
  readonly calls: Set<string>;
  hasFailed: boolean;
};

export type Note = {
  readonly id: number;
  savedAt: number | null;
  mayBeLost: boolean;
};

export type LastPerson = {
  person: string | null;
  since: number;
  isKnown: boolean;
};

export type DeviceWorld = {
  readonly session: Session;
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly startPage: (page: ModelPage) => DevicePage;
  readonly tabs: readonly Tab<DeviceApp>[];
  readonly load: (tab: Tab<DeviceApp>) => void;
  readonly notes: Note[];
  readonly last: LastPerson;
  readonly findings: Findings<Rule>;
  readonly tally: { pages: number; people: number };
};

export function keptNotes({ browser }: DeviceWorld): readonly unknown[] {
  const text = browser.deviceArea.values().get(NOTES_KEY);
  return text === undefined ? [] : notesIn(JSON.parse(text));
}

export function keptPerson({ browser }: DeviceWorld): string | null {
  return browser.deviceArea.values().get(PERSON_KEY) ?? null;
}

export function judgeDevice(world: DeviceWorld): void {
  const { findings, notes, last, browser } = world;
  const kept = keptNotes(world);
  const missing = notes.filter(
    ({ id, savedAt, mayBeLost }) =>
      savedAt !== null && !mayBeLost && !kept.includes(id)
  );
  if (missing.length > 0)
    breakRule(
      findings,
      'notes stay',
      `note ${missing.map(({ id }) => id).join(', ')} is gone`
    );
  if (new Set(kept).size < kept.length)
    breakRule(findings, 'once', `the notes are ${kept.join(', ')}`);
  const person = keptPerson(world);
  if (last.isKnown && person !== last.person)
    breakRule(
      findings,
      'person stays',
      `${String(last.person)} was the last, and ${String(person)} is kept`
    );
  const [problem] = browser.problems;
  if (problem !== undefined) breakRule(findings, 'code', problem);
}

function loses({ session, browser }: DeviceWorld, savedAt: number): boolean {
  return savedAt + browser.kind.savesAreasAfterMs >= session.ports.clock.now();
}

export function forgetUnsaved(world: DeviceWorld): void {
  const { browser, notes, last } = world;
  browser.deviceArea.loseUnsaved();
  for (const note of notes)
    if (note.savedAt === null || loses(world, note.savedAt))
      note.mayBeLost = true;
  if (loses(world, last.since)) last.isKnown = false;
}

export function forgetEverything(world: DeviceWorld): void {
  const { browser, notes, last, session } = world;
  browser.deviceArea.evict();
  for (const note of notes) note.mayBeLost = true;
  Object.assign(last, {
    person: null,
    since: session.ports.clock.now(),
    isKnown: true,
  });
}
