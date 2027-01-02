import { afterEach, expect, spyOn, test } from 'bun:test';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { SpaceIdleAutoCloseManager } from '@product/spaces-client/space-idle-auto-close';
import {
  SpaceModuleProvider,
  type SpaceRoomModule,
} from '@product/spaces-client/space-module-context';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { HOST_ID, makeRoom, mountCloseEnv } from './space-close-env';

afterEach(cleanup);

test('a game rules module that loads late keeps its held game open, and every read stays tracked', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [{ id: HOST_ID, clientId: 'host-device' }],
  });
  const holding: SpaceRoomModule = {
    ...createSpaceModule(assertRoomModuleName(SPACE_ROOM_NAME), [], {
      now: () => 0,
      random: () => 0.5,
      authority: false,
    }),
    heldGame: () => ({ game: 'match-1', screen: 'board' }),
  };
  const [module, setModule] = createSignal<SpaceRoomModule | undefined>(
    undefined
  );
  const warnings: unknown[][] = [];
  const warn = spyOn(console, 'warn').mockImplementation((...args) => {
    warnings.push(args);
  });
  const autoClosed: string[] = [];
  try {
    const { clock } = mountCloseEnv({
      viewerId: HOST_ID,
      room,
      children: () => (
        <SpaceModuleProvider value={module}>
          <SpaceIdleAutoCloseManager
            idleThresholdMs={60_000}
            onAutoClose={(id) => {
              autoClosed.push(id);
            }}
          />
        </SpaceModuleProvider>
      ),
    });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    flush();
    setModule(() => holding);
    flush();
    clock.advance(300_000);
    flush();
  } finally {
    warn.mockRestore();
  }
  expect(autoClosed).toEqual([]);
  expect(warnings.flat().join(' ')).not.toContain('STRICT_READ_UNTRACKED');
});
