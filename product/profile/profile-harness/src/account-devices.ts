import { DEVICE_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openAccountScreen } from '@product/test-world-harness/sign-in-method-actions';
import { Handles } from '@product/test-ids-shared/handles';

type ActorUi = Awaited<ReturnType<typeof actorUi>>;

const TAP_WAIT_MS = 15_000;

async function focus(ui: ActorUi): Promise<void> {
  await ui.get('harness-focus-probe').expect.hidden({ timeoutMs: 1 });
}

export const openDevices = scenarioAction({
  name: 'openDevices',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await openAccountScreen(s, ui);
    await ui.get(Handles.accountDevices).tap({ timeoutMs: TAP_WAIT_MS });
  },
});

export async function devicesShown(
  s: ProductHarness,
  actorId: string
): Promise<number | null> {
  try {
    const ui = await actorUi(s, actorId);
    await focus(ui);
    const text = await ui.get(Handles.accountDevicesCount).text();
    const count = Number.parseInt(text ?? '', 10);
    return Number.isNaN(count) ? null : count;
  } catch {
    return null;
  }
}

export async function currentDeviceMarked(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  try {
    const ui = await actorUi(s, actorId);
    const actor = s.actors.get(actorId);
    const deviceId =
      actor !== undefined
        ? await actor.deviceId()
        : (await s.harness.client(actorId)).secureStorage.getValue(
            DEVICE_ID_KEY
          );
    if (typeof deviceId !== 'string' || deviceId.length === 0) return false;
    await focus(ui);
    return await ui
      .get(Handles.accountDevice(deviceId))
      .get(Handles.accountDeviceCurrent)
      .isVisible();
  } catch {
    return false;
  }
}
