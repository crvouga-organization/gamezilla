import type { Timers } from '@platform/clock-shared/types';
import { createContext, useContext } from 'solid-js';

const LAND_POLL_MS = 100;
const LAND_POLLS = 40;

export type SpaceAdmissionsInFlight = {
  readonly record: (spaceId: string, mutationId: string) => void;
  readonly get: (spaceId: string) => string | null;
  readonly forget: (spaceId: string) => void;
  readonly recordStart: (spaceId: string, mutationId: string) => void;
  readonly recordLocalStart: (spaceId: string) => void;
  readonly startedHere: (spaceId: string) => boolean;
  readonly admittedHere: (spaceId: string) => boolean;
};

export function createSpaceAdmissionsInFlight(): SpaceAdmissionsInFlight {
  const inFlight = new Map<string, string>();
  const started = new Set<string>();
  const admitted = new Set<string>();
  return {
    record: (spaceId, mutationId) => {
      admitted.add(spaceId);
      inFlight.set(spaceId, mutationId);
    },
    recordStart: (spaceId, mutationId) => {
      started.add(spaceId);
      inFlight.set(spaceId, mutationId);
    },
    recordLocalStart: (spaceId) => {
      started.add(spaceId);
    },
    startedHere: (spaceId) => started.has(spaceId),
    admittedHere: (spaceId) => started.has(spaceId) || admitted.has(spaceId),
    get: (spaceId) => inFlight.get(spaceId) ?? null,
    forget: (spaceId) => {
      inFlight.delete(spaceId);
    },
  };
}

export const SpaceAdmissionsInFlightContext =
  createContext<SpaceAdmissionsInFlight | null>(null);

export function useSpaceAdmissionsInFlight(): SpaceAdmissionsInFlight | null {
  return useContext(SpaceAdmissionsInFlightContext);
}

type RoomNews = { readonly diagnostics: { readonly sequence: () => number } };

export function useSpaceStartedHere(
  spaceId: () => string,
  room: () => RoomNews | undefined
): () => boolean {
  const admissions = useSpaceAdmissionsInFlight();
  return () =>
    admissions?.startedHere(spaceId()) === true &&
    (room()?.diagnostics.sequence() ?? 0) === 0;
}

type MutationOutcomes = {
  readonly mutationOutcome: (
    mutationId: string
  ) => Promise<'pending' | 'confirmed' | 'rejected'>;
  readonly wakeUploads: () => void;
};

function sleep(timers: Timers, ms: number): Promise<void> {
  return new Promise((resolve) => {
    timers.setTimeout(resolve, ms);
  });
}

export async function admissionLanded(
  outcomes: MutationOutcomes,
  args: { readonly mutationId: string; readonly timers: Timers }
): Promise<'pending' | 'confirmed' | 'rejected'> {
  outcomes.wakeUploads();
  for (let poll = 0; poll < LAND_POLLS; poll++) {
    const outcome = await outcomes.mutationOutcome(args.mutationId);
    if (outcome !== 'pending') return outcome;
    await sleep(args.timers, LAND_POLL_MS);
  }
  return outcomes.mutationOutcome(args.mutationId);
}
