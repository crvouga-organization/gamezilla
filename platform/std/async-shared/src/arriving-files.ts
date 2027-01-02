import type { Timers } from '@platform/clock-shared/types';
import { startInTurns } from './start-in-turns';
import { untilItWorks } from './until-it-works';

type FileResponse = Pick<Response, 'arrayBuffer' | 'ok' | 'status'>;

export type FileRequests = {
  readonly isHere: (url: string) => boolean;
  readonly request: (url: string, init: RequestInit) => Promise<FileResponse>;
  readonly prepare: (url: string) => void;
  readonly monotonicNow: () => number;
  readonly timers: Pick<Timers, 'clearTimeout' | 'setTimeout'>;
};

type Answer = 'gone' | 'here' | 'lost' | 'refused for now';

const ANSWER_WITHIN_MS = 20_000;
const SHORTEST_PAUSE_MS = 500;
const LONGEST_PAUSE_MS = 8_000;
const TRIES_BEFORE_ANY_ANSWER = 3;
const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;

async function askFor(
  url: string,
  { request, timers }: FileRequests
): Promise<Answer> {
  const patience = new AbortController();
  const limit = timers.setTimeout(() => patience.abort(), ANSWER_WITHIN_MS);
  try {
    const answer = await request(url, {
      credentials: 'same-origin',
      signal: patience.signal,
    });
    timers.clearTimeout(limit);
    const { ok, status } = answer;
    if (status === TOO_MANY_REQUESTS || status >= FIRST_SERVER_ERROR)
      return 'refused for now';
    await answer.arrayBuffer();
    return ok ? 'here' : 'gone';
  } catch {
    timers.clearTimeout(limit);
    return 'lost';
  }
}

const pauseAfter = (failures: number): number =>
  Math.min(SHORTEST_PAUSE_MS * 2 ** (failures - 1), LONGEST_PAUSE_MS);

export function createFileArrivals(
  requests: FileRequests
): (url: string) => Promise<void> {
  const arrivals = new Map<string, Promise<void>>();
  const inTurn = startInTurns(requests);
  let isAnswered = false;
  const ask = async (url: string, tries: number): Promise<boolean> => {
    const answer = await askFor(url, requests);
    isAnswered ||= answer !== 'lost';
    if (answer === 'here') return true;
    const isHopeless = !isAnswered && tries >= TRIES_BEFORE_ANY_ANSWER;
    if (answer === 'gone' || isHopeless) return false;
    throw new Error(`${url} did not arrive: ${answer}`);
  };
  const bring = (url: string): Promise<void> =>
    new Promise((arrived) => {
      let tries = 0;
      inTurn(() =>
        untilItWorks({
          timers: requests.timers,
          pauseAfter,
          work: () => {
            tries += 1;
            return ask(url, tries);
          },
          done: (isHere) => {
            if (isHere) requests.prepare(url);
            else arrivals.delete(url);
            arrived();
          },
        })
      );
    });
  return (url) => {
    const arrival =
      arrivals.get(url) ??
      (requests.isHere(url) ? Promise.resolve() : bring(url));
    arrivals.set(url, arrival);
    return arrival;
  };
}
