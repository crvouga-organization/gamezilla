import * as z from 'zod';

const PUSH_SERVICES = [
  'fcm.googleapis.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
] as const;

const APPLE_PUSH_SERVICE = '.push.apple.com';

const LONGEST_ENDPOINT = 2048;
const MESSAGE_KEY = /^[A-Za-z0-9_-]{87}$/;
const MESSAGE_SECRET = /^[A-Za-z0-9_-]{22}$/;

function pushHost(endpoint: string): string | null {
  if (!URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  const plain =
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '';
  return plain ? url.hostname : null;
}

function isHostOf(host: string, service: string): boolean {
  return service.startsWith('.') ? host.endsWith(service) : host === service;
}

export function isPushEndpoint(endpoint: string): boolean {
  const host = pushHost(endpoint);
  return (
    host !== null && PUSH_SERVICES.some((service) => isHostOf(host, service))
  );
}

export function mustShowEveryPush(endpoint: string): boolean {
  const host = pushHost(endpoint);
  return host !== null && isHostOf(host, APPLE_PUSH_SERVICE);
}

export const pushAddress = z.object({
  endpoint: z.string().max(LONGEST_ENDPOINT).refine(isPushEndpoint),
  messageKey: z.string().regex(MESSAGE_KEY),
  messageSecret: z.string().regex(MESSAGE_SECRET),
  serverKey: z.string().regex(MESSAGE_KEY),
});

export type PushAddress = z.infer<typeof pushAddress>;
