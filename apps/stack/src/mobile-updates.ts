import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { retainedAssetStore } from './retained-asset-store';

export async function mobileUpdate(
  key: string,
  env: ApiWorkerEnv,
  head = false
): Promise<Response | null> {
  try {
    const store = await retainedAssetStore(
      env,
      createGlobalHttpClient(),
      1,
      'mobile-updates'
    );
    const object = await store?.get(key);
    if (!object) return null;
    if (head) await object.body.cancel();
    return new Response(head ? null : object.body, {
      headers: {
        'Content-Type': object.contentType,
        'Content-Length': String(object.size),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': key.endsWith('.zip')
          ? 'public, max-age=31536000, immutable'
          : 'no-store',
      },
    });
  } catch {
    return unavailableUpdate();
  }
}

function unavailableUpdate(): Response {
  return new Response('Update temporarily unavailable', {
    status: 503,
    headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' },
  });
}

export async function nativeDescriptor(
  response: Response,
  native: string,
  origin: string
): Promise<Response> {
  try {
    const bytes = await response.bytes();
    const descriptor: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      !descriptor ||
      typeof descriptor !== 'object' ||
      !('version' in descriptor) ||
      typeof descriptor.version !== 'string' ||
      !descriptor.version.startsWith(native + '+')
    )
      return unavailableUpdate();
    if (!matchesArchive(descriptor, origin)) return unavailableUpdate();
    return new Response(bytes, { headers: response.headers });
  } catch {
    return unavailableUpdate();
  }
}

function matchesArchive(descriptor: object, origin: string): boolean {
  return (
    'checksum' in descriptor &&
    typeof descriptor.checksum === 'string' &&
    /^[a-f0-9]{64}$/.test(descriptor.checksum) &&
    'url' in descriptor &&
    descriptor.url === origin + '/assets/mobile-' + descriptor.checksum + '.zip'
  );
}
