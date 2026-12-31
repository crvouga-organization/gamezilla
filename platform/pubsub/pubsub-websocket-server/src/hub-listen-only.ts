export const HUB_LISTEN_ONLY_HEADER = 'x-pubsub-listen-only';

export function decodeHubListenOnly(raw: string | null): boolean {
  return raw === '1';
}
