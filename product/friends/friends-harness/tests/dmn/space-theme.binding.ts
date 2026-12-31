import { bindDecisions } from '@platform/dmn-shared/registry';
import { scopedApplicationLayer } from '@product/permissions-harness/application';
import { accessClientLayer } from '@product/permissions-harness/client-layers';
import {
  type CaseInput,
  spacePresenceOf,
} from '@product/permissions-shared/people';
import {
  replayOperation,
  type ServerOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import {
  SPACE_ID,
  SPACE_TABLES,
} from '@product/space-server-harness/space-tables';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { seedPlaceInSpace } from '@product/spaces-harness/space-decision-world';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { setSpaceThemeMutation } from '@product/spaces-shared/space-settings-mutations';

function scopeOf(input: CaseInput) {
  const control = input['their device is in control'];
  if (control !== 'yes' && control !== 'no')
    throw new Error('The space theme case must specify device control');
  return {
    spacePresence: spacePresenceOf(input),
    spaceInControl: control === 'yes',
  };
}

const device = { clientId: 'phone', token: 'first' };
const otherDevice = { clientId: 'tablet', token: 'second' };
const applyTheme = replayOperation(setSpaceThemeMutation, () => ({
  spaceId: SPACE_ID,
  theme: 'twilight',
  spaceControl: device,
}));

function unexpectedRoomOperation(): never {
  throw new Error('Applying a theme only needs to read device control');
}

const applyFromPhone: ServerOperation = (c) => {
  const control = scopeOf(c.input).spaceInControl ? device : otherDevice;
  return applyTheme({
    ...c,
    env: {
      ...c.env,
      rooms: {
        read: async (topic) => {
          if (topic !== spaceRoomTopic(SPACE_ID))
            throw new Error('Checking control of the wrong space');
          return SpaceDeviceControlAttr.controls({ [c.env.actorId]: control });
        },
        hasAuthority: unexpectedRoomOperation,
        setAvailability: unexpectedRoomOperation,
        send: unexpectedRoomOperation,
        disconnect: unexpectedRoomOperation,
        sendAndDisconnect: unexpectedRoomOperation,
        eraseIdentity: unexpectedRoomOperation,
      },
    },
  });
};

bindDecisions({
  spec: 'space-theme',
  layers: {
    'application decision': scopedApplicationLayer(scopeOf),
    'server enforcement': serverEnforcementLayer({
      tables: SPACE_TABLES,
      seed: seedPlaceInSpace,
      operationFor: () => applyFromPhone,
    }),
    'client gating': accessClientLayer({ tables: SPACE_TABLES }, scopeOf),
  },
});
