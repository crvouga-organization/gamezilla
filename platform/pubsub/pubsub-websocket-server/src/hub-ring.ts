import { crash } from '@platform/assert-shared/crash';
import type { Topic } from '@platform/pubsub-shared/topic';
import { countIn, isWrongHub } from './hub-answers';
import { encodeHubGrants, HUB_GRANTS_HEADER } from './hub-http';
import {
  encodeHubMuxIdentity,
  HUB_LISTEN_ONLY_HEADER,
  HUB_MUX_HEADER,
  HUB_MUX_IDENTITY_HEADER,
  type HubMuxIdentity,
} from './hub-listen-only';
import {
  type HubSeat,
  hubIndexOf,
  hubNameAt,
  RING_SIZES,
  seated,
} from './hub-seat';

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

export type HubUpgradeOptions = {
  readonly listenOnly?: boolean;
  readonly mux?: boolean;
  readonly identity?: HubMuxIdentity;
};

export function hubUpgradeRequest(
  request: Request,
  grants: readonly Topic[],
  seat: HubSeat | null,
  options?: HubUpgradeOptions
): Request {
  const upgrade = seated(request, seat);
  upgrade.headers.set(HUB_GRANTS_HEADER, encodeHubGrants(grants));
  if (options?.listenOnly === true)
    upgrade.headers.set(HUB_LISTEN_ONLY_HEADER, '1');
  else upgrade.headers.delete(HUB_LISTEN_ONLY_HEADER);
  if (
    options?.mux === true &&
    options.listenOnly !== true &&
    options.identity !== undefined
  ) {
    upgrade.headers.set(HUB_MUX_HEADER, '1');
    upgrade.headers.set(
      HUB_MUX_IDENTITY_HEADER,
      encodeHubMuxIdentity(options.identity)
    );
  } else {
    upgrade.headers.delete(HUB_MUX_HEADER);
    upgrade.headers.delete(HUB_MUX_IDENTITY_HEADER);
  }
  return upgrade;
}

export async function connectAtHome(
  { hubs, ring }: { readonly hubs: HubNamespace; readonly ring: HubRing },
  request: Request,
  grants: readonly [Topic, ...Topic[]],
  options?: Pick<HubUpgradeOptions, 'mux' | 'identity'>
): Promise<Response> {
  for (let refused = 0; refused < RING_SIZES; refused += 1) {
    const count = ring.count();
    const index = hubIndexOf(grants[0], count);
    const response = await hubAt(hubs, index).fetch(
      hubUpgradeRequest(request, grants, { index, count }, options)
    );
    if (!ring.learn(response) || !isWrongHub(response)) return response;
  }
  crash(false, 'a ring grew more often than it has sizes');
}
