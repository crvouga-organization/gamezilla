import { expect } from 'bun:test';
import { decideForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { spaceDeviceControlFor } from '@product/spaces-device-shared/space-device-state';
import {
  closeSpaceMembers,
  joinViaLink,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  changeThemeHost,
  chooseThemeControl,
  currentSpaceTheme,
  enableThemes,
  sendSpaceTheme,
  setThemeAccess,
  themeActor,
  themeSpace,
} from '@product/spaces-harness/space-theme-scenario';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { Handles } from '@product/test-ids-shared/handles';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  type HarnessWorld,
  recall,
  remember,
} from '@product/test-world-harness/spec-world';

async function hostedSpace(w: HarnessWorld, granted: boolean) {
  if (granted) await w.s.read(enableThemes);
  for (const actor of ['alice', 'bob']) {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.read(async (s) => s.actors.get(actor)?.openLink('/'));
  }
  await w.s.apply(startSpace, 'alice');
  const link = await w.s.read(readSpaceLink, 'alice');
  if (!link) throw new Error('Missing space link');
  await w.s.apply(joinViaLink, 'bob', link);
}

async function control(s: ProductHarness, actor: string) {
  const { id } = await themeSpace(s);
  const env = await themeActor(s, actor);
  const current = spaceDeviceControlFor(
    await env.rooms.read(spaceRoomTopic(id)),
    env.actorId
  );
  if (!current) throw new Error('Expected a controlling device for ' + actor);
  return current;
}

async function preview(w: HarnessWorld, name: string) {
  const ui = await w.s.read(actorUi, 'alice');
  await ui.get(Handles.spaceSettings).tap();
  await ui.get(Handles.spaceMembersClose).expect.visible({ timeoutMs: 3000 });
  await w.s.read(chooseThemeControl, '[role="tab"]', 'Theme');
  await w.s.read(chooseThemeControl, '[role="radio"]', name);
}

async function applyTwilight(w: HarnessWorld) {
  await preview(w, 'Twilight');
  await w.s.read(chooseThemeControl, 'button', 'Apply to space');
  await w.s.until((s) => currentSpaceTheme(s, 'bob'), {
    pred: (t) => t === 'twilight',
  });
  await w.s.apply(closeSpaceMembers, 'alice');
}

async function defaultTheme(w: HarnessWorld) {
  for (const actor of ['alice', 'bob'])
    expect(await w.s.read(currentSpaceTheme, actor)).toBe('default');
}

async function attempt(
  w: HarnessWorld,
  actor: string,
  theme: 'twilight' | 'aurora'
) {
  const device = await w.s.read(control, actor);
  const proof =
    actor === 'alice' ? { clientId: 'tablet', token: 'earlier' } : device;
  try {
    await w.s.read(sendSpaceTheme, actor, theme, proof);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    remember(w, 'theme-refusal', error.message);
  }
}

Given('Alice hosts a space with theme access and Bob has joined', (w) =>
  hostedSpace(w, true)
);
Given('Alice hosts a space without theme access and Bob has joined', (w) =>
  hostedSpace(w, false)
);
Given('Bob prefers reduced motion in the space', async (w) => {
  await w.s.read(async (s) =>
    s.actors.get('bob')?.device.setReducedMotion(true)
  );
});
When('Alice applies Twilight to the space', applyTwilight);
Given('Alice has applied Twilight to the space', applyTwilight);
Then('Alice and Bob see Twilight on the space home', async (w) => {
  for (const actor of ['alice', 'bob']) {
    await w.s.until(async (s) => {
      const page = await actorPage(s, actor);
      return (
        page.querySelector(
          `[data-actor="${actor}"] [data-theme-banner="twilight"]`
        ) !== null
      );
    });
  }
});
Then('Bob keeps his own accessibility settings', async (w) => {
  const page = await w.s.read(actorPage, 'bob');
  expect(
    page.querySelector('[data-actor="bob"] [data-reduced-motion="true"]')
  ).not.toBeNull();
});
When('Alice previews Aurora in the space settings', (w) =>
  preview(w, 'Aurora')
);
Then('Alice sees Aurora in the preview', async (w) => {
  const page = await w.s.read(actorPage, 'alice');
  expect(
    page.querySelector('[data-actor="alice"] [data-theme-banner="aurora"]')
  ).not.toBeNull();
});
Then('the space keeps its default theme', defaultTheme);
Given('Bob can apply themes to spaces he hosts', async (w) => {
  const access = await w.s.read(async (s) => {
    const identity = await themeActor(s, 'bob');
    const nowMs = identity.now().getTime();
    return decideForActor(s.harness.serverSql.sqlClient, {
      identity,
      nowMs,
      clientAtMs: nowMs,
      key: PERMISSION.spacesApplyTheme,
      scope: { spacePresence: 'host', spaceInControl: true },
    });
  });
  expect(access.allowed).toBe(true);
});
When("Bob tries to apply Aurora to Alice's space", (w) =>
  attempt(w, 'bob', 'aurora')
);
Then('the space theme change is refused', (w) => {
  expect(recall(w, 'theme-refusal')).toContain('cannot change');
});
Given('Alice has taken control on her phone', async (w) => {
  const current = await w.s.read(control, 'alice');
  expect(current.clientId).not.toBe('tablet');
});
When("Alice's tablet sends its earlier change to Twilight", (w) =>
  attempt(w, 'alice', 'twilight')
);
When("Alice's access to space themes ends", (w) =>
  w.s.read(setThemeAccess, false)
);
Given("Alice's access to space themes has ended", (w) =>
  w.s.read(setThemeAccess, false)
);
Then('Alice and Bob see the default theme', defaultTheme);
Then('the space stays open', async (w) => {
  const ui = await w.s.read(actorUi, 'bob');
  await ui.get(Handles.spaceActive).expect.visible();
});
Then("Alice's choice of Twilight is saved", async (w) => {
  expect((await w.s.read(themeSpace)).theme).toBe('twilight');
});
When('Bob takes over as host of the space', (w) =>
  w.s.read(changeThemeHost, 'bob')
);
Then('everyone sees the default theme', defaultTheme);
When('Alice resets the space theme to Default', async (w) => {
  const device = await w.s.read(control, 'alice');
  await w.s.read(sendSpaceTheme, 'alice', 'default', device);
});
When('Alice gets access to space themes again', (w) =>
  w.s.read(setThemeAccess, true)
);
