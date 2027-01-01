export const HUB_LISTEN_ONLY_HEADER = 'x-pubsub-listen-only';
export const HUB_MUX_HEADER = 'x-pubsub-mux';
export const HUB_MUX_IDENTITY_HEADER = 'x-pubsub-mux-identity';

export function decodeHubListenOnly(raw: string | null): boolean {
  return raw === '1';
}

export function decodeHubMux(raw: string | null): boolean {
  return raw === '1';
}
