import {
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { readAttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { closeBuilder } from './builder-session';
import { contentClient } from './content-actions';
import { selectContentDocument } from './content-selection';
import type { ContentHarness } from './content-system';

export const watchContentFaults: NonNullable<
  SystemDefinition<ContentHarness>['watchFaults']
> = (surface, step, initial) => {
  const [id] = step.args;
  return directFaults<ContentHarness>(({ clients, offline, builders }) => {
    const devices = [...clients.keys()];
    return {
      contentDeviceOffline: {
        choices: devices.filter((key) => !offline.has(key)).map((key) => [key]),
        evidence: offline.size,
      },
      reopenContentDevice: {
        choices: devices
          .filter((key) => !builders.has(key))
          .map((key) => [key]),
        evidence: typeof id === 'string' ? clients.get(id) : undefined,
      },
    };
  })(surface, step, initial);
};

export function disconnectContentDevice(
  s: ContentHarness,
  clientId: string
): void {
  s.net(clientId, 'all').set('down');
  contentClient(s, clientId).online(false);
  s.offline.add(clientId);
}

export const contentDeviceOffline = defineAction<ContentHarness, [string]>({
  name: 'contentDeviceOffline',
  weight: (s) => (s.offline.has('alice:phone') ? 0 : 1),
  args: ['alice:phone'],
  act: disconnectContentDevice,
});
export const contentDeviceOnline = defineAction<ContentHarness, [string]>({
  name: 'contentDeviceOnline',
  weight: (s) => (s.offline.has('alice:phone') ? 2 : 0),
  args: ['alice:phone'],
  act: connectContentDevice,
});

export async function connectContentDevice(
  s: ContentHarness,
  clientId: string
): Promise<void> {
  s.net(clientId, 'all').set('ok');
  s.offline.delete(clientId);
  contentClient(s, clientId).online(true);
  await contentClient(s, clientId).connect();
}

export const reopenContentDevice = defineAction<ContentHarness, [string]>({
  name: 'reopenContentDevice',
  weight: (s) => (s.builders.has('alice:phone') ? 0 : 1),
  args: ['alice:phone'],
  act: async (s: ContentHarness, clientId: string) => {
    const documentId = s.editors.get(clientId)?.documentId;
    const selected = s.playSelections.get(clientId);
    s.editors.delete(clientId);
    s.playSelections.delete(clientId);
    closeBuilder(s, clientId);
    await s.node(clientId).restart({ preserveLocalDb: true });
    if (s.offline.has(clientId)) contentClient(s, clientId).online(false);
    if (documentId !== undefined)
      await selectContentDocument(s, clientId, documentId);
    if (selected !== undefined) {
      const library = await readAttemptLibrary(contentClient(s, clientId).db);
      const attempt = library.attempts.find(
        (entry) => entry.id === selected.attemptId
      );
      if (attempt !== undefined)
        s.playSelections.set(clientId, {
          attemptId: attempt.id,
          positionId: attempt.current_position_id,
        });
    }
  },
});

export const OFFLINE_ACTIONS = [
  contentDeviceOffline,
  contentDeviceOnline,
  reopenContentDevice,
] as const;
