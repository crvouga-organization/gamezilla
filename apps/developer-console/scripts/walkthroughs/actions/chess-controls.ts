import { stopActiveSpace } from '@product/app-shell-harness/journey-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import { chooseGlobalMenuItem } from '@product/test-world-harness/driver-gestures';
import type { Director, Player } from '@product/walkthrough-harness/director';
import { openMode } from './mode';
import { authenticate, open } from './people';
import { host } from './play';

const premoves = 'chess-moves-premoves-switch';
const legal = 'chess-board-legal-moves-switch';
const last = 'chess-board-last-move-switch';

async function chessSettings(p: Player) {
  await host(p);
  await openMode(p, 'settings', 'chess');
  await p.see(premoves);
}

async function closeSpace(p: Player) {
  await stopActiveSpace(p.ui);
  await p.see(H.spaceStopped);
  await p.goto('/');
  await p.see(H.spaceStart);
}

export async function disablePremoves(d: Director) {
  await open(d);
  await d.step(
    ['disable', 'Chess settings', d.all],
    'Turn off premoves on both devices before pairing',
    'Neither player can queue moves while waiting',
    () =>
      d.together(d.all, async (p) => {
        await chessSettings(p);
        await p.hit(premoves);
        await p.attribute(premoves, 'aria-checked', 'false');
        await closeSpace(p);
      })
  );
}

async function checkSwitches(p: Player, showLast: boolean) {
  await p.attribute(premoves, 'aria-checked', String(!showLast));
  await p.attribute(legal, 'aria-checked', String(!showLast));
  await p.attribute(last, 'aria-checked', String(showLast));
}

export async function chessControls(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A');
  const b = d.actor('B');
  await d.step(
    ['choose', 'Chess settings', 'A'],
    'Turn off premoves and legal move hints',
    'The last move stays highlighted',
    async () => {
      await chessSettings(a);
      await a.hit(premoves, legal);
      await checkSwitches(a, true);
    }
  );
  await d.step(
    ['follow', 'Chess settings', d.all],
    'Close the first space and open chess settings on the second device',
    'Only the last move is enabled on the second device',
    async () => {
      await closeSpace(a);
      await chessSettings(b);
      await checkSwitches(b, true);
    }
  );
  await d.step(
    ['reverse', 'Chess settings', d.all],
    'Enable premoves and legal moves and turn off the last move highlight',
    'The first device also shows only the last move highlight turned off',
    async () => {
      await b.hit(premoves, legal, last);
      await checkSwitches(b, false);
      await closeSpace(b);
      await chessSettings(a);
      await checkSwitches(a, false);
    }
  );
  await soundSettings(d);
}

async function soundSettings(d: Director) {
  const a = d.actor('A');
  const b = d.actor('B');
  await d.step(
    ['mute', 'Sound', d.all],
    'Close the space and mute sound on the first device',
    'Both devices show sound off and hide the volume slider',
    async () => {
      await closeSpace(a);
      await d.together(d.all, async (p) => {
        await chooseGlobalMenuItem(p.ui, H.globalMenuSettings, 12000);
        await p.see(H.settingsVolumeControl);
      });
      await a.hit(H.soundEffectsSwitch);
      await d.together(d.all, async (p) => {
        await p.attribute(H.soundEffectsSwitch, 'aria-checked', 'false');
        await p.absent(H.settingsVolumeControl);
      });
    }
  );
  await d.step(
    ['restore', 'Sound', d.all],
    'Turn sound back on from the second device',
    'The volume slider returns on both devices',
    async () => {
      await b.hit(H.soundEffectsSwitch);
      await d.together(d.all, async (p) => p.see(H.settingsVolumeControl));
    }
  );
}
