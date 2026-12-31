import { Handles } from '@product/test-ids-shared/handles';
import { type ActorHarness, actorUi } from './actor-ui';
import { expectShellShown } from './driver-gestures';

const WAIT_MS = 15_000;

export async function chooseOfflineCommand(
  s: ActorHarness,
  actorId: string,
  mode: 'online' | 'offline'
): Promise<void> {
  const ui = await actorUi(s, actorId);
  await expectShellShown(ui, WAIT_MS);
  const offline = mode === 'offline';
  if ((await ui.get(Handles.statusWorkOffline).isVisible()) === offline) return;
  const account = ui.get(Handles.statusCurrentUser);
  const chrome = (await account.isVisible())
    ? account
    : ui.get(Handles.spaceClose);
  await chrome.key('commandPalette');
  const input = ui.get(Handles.commandPaletteInput);
  await input.expect.visible({ timeoutMs: WAIT_MS });
  await input.clear();
  await input.input(offline ? 'Work offline' : 'Work online');
  await input.key('enter');
  await s.session.waitForIdle();
}
