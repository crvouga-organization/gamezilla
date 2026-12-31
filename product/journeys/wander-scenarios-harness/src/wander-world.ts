import type { Device } from '@product/journey-scenarios-harness/cast';
import { DEVICES } from '@product/journey-scenarios-harness/cast';
import type { JourneyWorld } from '@product/journey-scenarios-harness/journey-world';
import {
  isDisturbed,
  worldOf,
} from '@product/journey-scenarios-harness/journey-world';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Page } from './page-reading';
import { readPage } from './page-reading';

export const TAPS_ARE_ANSWERED = 'app.taps-are-answered';
export const LEAVES_UNASKED = 'app.leaves-without-being-asked';

export type Offence = {
  readonly rule: string;
  readonly what: string;
  readonly shown: string;
};

const TROUBLE_SURFACES_WITHIN_MS = 20_000;

type Mood = {
  readonly troubledAt: number;
  readonly failures: ReadonlySet<string>;
};

const UNTROUBLED: Mood = { troubledAt: -Infinity, failures: new Set() };

export type Wander = {
  readonly offences: Offence[];
  readonly places: Set<string>;
  readonly moods: Map<Device, Mood>;
  readonly glance: {
    at: number;
    pages: Map<Device, Page>;
  };
};

const wanders = new WeakMap<JourneyWorld, Wander>();

export function wanderOf(s: ProductHarness): Wander {
  const world = worldOf(s);
  const known = wanders.get(world);
  if (known !== undefined) return known;
  const wander: Wander = {
    offences: [],
    places: new Set(),
    moods: new Map(),
    glance: { at: -1, pages: new Map() },
  };
  wanders.set(world, wander);
  return wander;
}

export function lookAgain(s: ProductHarness): void {
  wanderOf(s).glance.pages.clear();
}

export function openDevices(s: ProductHarness): readonly Device[] {
  const { devices } = worldOf(s).model;
  return DEVICES.filter((device) => devices[device].app === 'open');
}

export async function pageOn(s: ProductHarness, device: Device): Promise<Page> {
  const { glance, places } = wanderOf(s);
  const now = s.harness.clock.now();
  if (glance.at !== now) glance.pages.clear();
  glance.at = now;
  const page = glance.pages.get(device) ?? (await readPage(s, device));
  glance.pages.set(device, page);
  places.add(page.path);
  return page;
}

export function isCalm(s: ProductHarness, device: Device): boolean {
  const world = worldOf(s);
  return !isDisturbed(world, device) && !world.slowPhones.has(device);
}

export async function isIdle(
  s: ProductHarness,
  device: Device
): Promise<boolean> {
  const { waits } = await pageOn(s, device);
  return waits.length === 0 && !s.harness.browser(device).wouldAsk();
}

export function isAskedToLeave(s: ProductHarness, device: Device): boolean {
  return s.harness.browser(device).tab()?.page.kind === 'question';
}

export async function failuresOutOfTheBlue(
  s: ProductHarness,
  device: Device
): Promise<readonly string[]> {
  const { moods } = wanderOf(s);
  const { unexplained } = await pageOn(s, device);
  const now = s.harness.clock.now();
  const before = moods.get(device) ?? UNTROUBLED;
  const troubledAt = isCalm(s, device) ? before.troubledAt : now;
  moods.set(device, { troubledAt, failures: new Set(unexplained) });
  if (now - troubledAt <= TROUBLE_SURFACES_WITHIN_MS) return [];
  return unexplained.filter((failure) => !before.failures.has(failure));
}
