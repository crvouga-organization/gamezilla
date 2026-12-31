import { wallSleep } from '@platform/clock-shared/wall-timers';
import { doorbellUrl } from '@product/app-module-shared/doorbell';
import { SOLO_SPACES_KEY } from '@product/solo-spaces-client/solo-space-list';
import { spaceDoor } from '@product/space-doorbell-client/space-doorbell';
import { type Device, takeAddress } from './live-browser';

const VISITS = 15;
const VISIT_AGAIN_MS = 1_000;

function visitScript(apiOrigin: string, spaceId: string): string {
  const url = new URL(doorbellUrl(spaceDoor(spaceId)), apiOrigin).href;
  return `(async () => {
    const kept = localStorage.getItem(${JSON.stringify(SOLO_SPACES_KEY)}) ?? '';
    if (!kept.includes(${JSON.stringify(JSON.stringify(spaceId))})) return false;
    await fetch(${JSON.stringify(url)}, { method: 'POST' }).catch(() => undefined);
    return true;
  })()`;
}

export async function takeSharedAddress(
  {
    view,
    apiOrigin,
  }: Pick<Device, 'apiOrigin'> & {
    readonly view: Pick<Device['view'], 'evaluate'>;
  },
  sleep: (ms: number) => Promise<unknown> = wallSleep
): Promise<string> {
  const address = await takeAddress(view);
  const spaceId = /^\/space\/([^/]+)/u.exec(new URL(address).pathname)?.[1];
  if (spaceId === undefined) return address;
  const visit = visitScript(apiOrigin, spaceId);
  for (let visits = 0; visits < VISITS; visits += 1) {
    if ((await view.evaluate(visit)) === false) return address;
    await sleep(VISIT_AGAIN_MS);
  }
  throw new Error('the space stayed on its own device after its link was used');
}
