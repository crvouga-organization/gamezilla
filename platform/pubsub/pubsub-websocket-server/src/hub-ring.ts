import { countIn } from './hub-answers';
import { hubNameAt } from './hub-seat';

export type HubNamespace = {
  idFromName(name: string): object;
  get(id: object): { fetch: (request: Request) => Promise<Response> };
};

export function hubAt(hubs: HubNamespace, index: number) {
  return hubs.get(hubs.idFromName(hubNameAt(index)));
}

export type HubRing = {
  readonly count: () => number;
  readonly learn: (response: Response) => boolean;
};

export function createHubRing(): HubRing {
  let count = 1;
  return {
    count: () => count,
    learn(response) {
      const told = countIn(response);
      if (told <= count) return false;
      count = told;
      return true;
    },
  };
}
