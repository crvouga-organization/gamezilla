import type { HubMuxIdentity } from '@platform/pubsub-websocket-server/hub-listen-only';

/** Only the request created inside this worker carries an admitted player. */
const active = new WeakMap<Request, HubMuxIdentity>();

export async function dispatchLiveSearch(
  dispatch: (request: Request) => Promise<Response>,
  request: Request,
  identity: HubMuxIdentity
): Promise<Response> {
  active.set(request, identity);
  try {
    return await dispatch(request);
  } finally {
    active.delete(request);
  }
}

export function takeLiveSearchIdentity(
  request: Request
): HubMuxIdentity | undefined {
  const identity = active.get(request);
  if (identity !== undefined) active.delete(request);
  return identity;
}
