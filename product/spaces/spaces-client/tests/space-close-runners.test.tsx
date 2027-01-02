import { afterEach, expect, spyOn, test } from 'bun:test';
import { LocalSoloSpacesProvider } from '@product/spaces-client/local-solo-spaces';
import {
  type SpaceCloseRequest,
  StopSpaceRequestRunner,
} from '@product/spaces-client/space-close-runners';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { cleanup, waitFor } from '@solidjs/testing-library';
import {
  GUEST_ID,
  HOST_ID,
  makeRoom,
  mountCloseEnv,
  SPACE_ID,
} from './space-close-env';

afterEach(cleanup);

// regression: back-to-spaces-leads-to-the-page-before
test('asking to stop a space reads what would be lost once, without a stray subscription', async () => {
  const room = await makeRoom({
    state: { ...SpaceMembersRoomAttr.hostMemberId(HOST_ID) },
    roster: [
      { id: HOST_ID, clientId: 'host-device' },
      { id: GUEST_ID, clientId: 'guest-device' },
    ],
  });
  const warnings: unknown[][] = [];
  const warn = spyOn(console, 'warn').mockImplementation((...args) => {
    warnings.push(args);
  });
  const asked: SpaceCloseRequest[] = [];
  try {
    mountCloseEnv({
      viewerId: HOST_ID,
      room,
      children: () => (
        <LocalSoloSpacesProvider>
          <StopSpaceRequestRunner
            request={{ spaceId: SPACE_ID, confirm: true }}
            onDone={() => undefined}
            onConfirm={(request) => asked.push(request)}
          />
        </LocalSoloSpacesProvider>
      ),
    });
    await waitFor(() => expect(asked).toHaveLength(1));
  } finally {
    warn.mockRestore();
  }
  expect(asked[0]?.risk).toBeDefined();
  expect(warnings.flat().join(' ')).not.toContain('STRICT_READ_UNTRACKED');
});
