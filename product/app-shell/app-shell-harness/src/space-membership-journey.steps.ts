import { validation } from '@platform/assert-shared/singleton';
import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  chooseSpaceEnd,
  expectSpaceEndOffered,
} from '@product/spaces-harness/space-bar-gestures';
import { Handles } from '@product/test-ids-shared/handles';
import type { DrivenRoute } from '@product/test-world-harness/product-journey';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import type { JourneyDriver, JourneyWorld } from './journey-types';
import { playProductRoute } from './product-journey-driver';
import { expectInSpace } from './space-gestures';

const { When, Then } = stepsFor<JourneyWorld>();
const timeoutMs = JOURNEY_WAIT_MS;
async function canRejoin(ui: JourneyDriver) {
  await expectVisible(ui, Handles.spaceJoin);
  await ui.get(Handles.spaceJoin).wait('enabled', { timeoutMs });
  await ui.get(Handles.spaceStopped).expect.hidden({ timeoutMs });
}
async function joined(ui: JourneyDriver) {
  await expectInSpace(ui);
  await expectSpaceEndOffered(ui, 'leave', timeoutMs);
  await ui.get(Handles.spaceJoin).expect.hidden({ timeoutMs });
}

async function visit(w: JourneyWorld, name: DrivenRoute) {
  const host = w.journey;
  const link = await host.spaceLink();
  const guest = (label: string, read: (ui: JourneyDriver) => Promise<void>) =>
    host.actAsGuest(label, read);
  const join = () =>
    guest('join the open space', (ui) => tap(ui, Handles.spaceJoin));
  await playProductRoute(w, name, {
    events: {
      'Opens an open space link': async () => {
        await host.openGuest(link);
        await join();
      },
      PersonJoined: () => guest('see the space bar', expectInSpace),
      'Leaves a space with nothing to lose': () =>
        guest('leave without being asked', async (ui) => {
          validation.ok(
            (await chooseSpaceEnd(ui, 'leave', timeoutMs)) === 'ended',
            'Leaving a space with no progress asked for confirmation'
          );
        }),
      PersonLeft: () => guest('see the departure', canRejoin),
      'Joins the open space again': join,
    },
    observations: {
      'Spaces: Joining a space': () =>
        guest('join request accepted', async (ui) => {
          await ui.get(Handles.spaceJoin).expect.hidden({ timeoutMs });
          await ui
            .get(Handles.spaceJoinNotConfirmed)
            .expect.hidden({ timeoutMs });
        }),
      'Spaces: Joined a space': () => guest('guest can leave', joined),
      'Spaces: Leaving a space': async () => {
        await guest('leave submitted', (ui) =>
          ui.get(Handles.spaceClose).expect.hidden({ timeoutMs })
        );
        await host.act('host keeps the space open', (ui) =>
          expectSpaceEndOffered(ui, 'stop', timeoutMs)
        );
      },
      'Spaces: Left space': () => guest('guest may return', canRejoin),
    },
  });
  if (link !== (await host.spaceLink()))
    throw new Error('The hosted space changed during the visit');
}

When('a guest joins from its link and leaves', (w) =>
  visit(w, 'Joining an open space keeps leaving available')
);
When('a guest joins from its link, leaves and joins again', (w) =>
  visit(w, 'A left space can be joined again while open')
);
Then(
  'the guest can rejoin and the host still has the same open space',
  async (w) => {
    await w.journey.actAsGuest('rejoin offered', canRejoin);
    await w.journey.act('host is still in charge', (ui) =>
      expectSpaceEndOffered(ui, 'stop', timeoutMs)
    );
  }
);
Then(
  'the guest is back in the host’s space with the choice to leave',
  async (w) => {
    await w.journey.actAsGuest('guest may leave again', joined);
    const guest = await w.journey.guestMember();
    await w.journey.act('host sees the same guest again', async (ui) => {
      await tap(ui, Handles.spaceMembersButton);
      await expectVisible(ui, Handles.spaceRemovePerson(guest));
      await tap(ui, Handles.spaceMembersClose);
    });
  }
);
