import { runClient } from '@platform/sign-in-inhouse-harness/actor';
import { sessionUserOf } from '@platform/sign-in-inhouse-harness/checks';
import { identityKey } from '@platform/sign-in-inhouse-harness/model';
import { signInWithPasskeyKept } from '@platform/sign-in-inhouse-harness/passkey-flows';
import { grantOf } from '@platform/sign-in-inhouse-harness/provider-grants';
import {
  accountAt,
  NO_PROVIDER_FAULTS,
} from '@platform/sign-in-inhouse-harness/providers';
import type { ActorState } from '@platform/sign-in-inhouse-harness/types';
import { setFaultsFlow } from '@platform/sign-in-inhouse-harness/world-flows';
import { createPasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import { createInMemoryAuthClientStorage } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { OAUTH_PROVIDER_IDS } from '@platform/sign-in-shared/sign-in-method';
import { deliverNotice } from './sign-in-events';
import type { Method, Snapshot } from './sign-in-record';
import { createLinkTrouble } from './sign-in-trouble';
import type { SignInWorld } from './sign-in-world';
import { lookAround } from './sign-in-world';

const SIGN_OUTS_ARRIVE_MS = 11 * 60_000;

function newDevice(world: SignInWorld): ActorState {
  return world.start('a-new-device', {
    storage: createInMemoryAuthClientStorage(),
    keychain: createPasskeyKeychainEmulator(
      world.session.fork('a-new-keychain').ports.createId
    ),
    link: createLinkTrouble({
      turnstile: world.turnstile,
      device: 'a-new-device',
      faults: world.faults,
      struck: () => undefined,
    }),
    clock: { aheadMs: 0 },
    unsure: false,
  });
}

async function emailAt(
  { store, directory }: SignInWorld,
  provider: OauthProviderId,
  key: string
): Promise<string | null> {
  const idp = store.idps[provider];
  for (const email of directory[provider]) {
    const account = accountAt(idp, email);
    if (account === null) continue;
    const { subject } = await grantOf(idp, provider, account.id);
    if (identityKey(provider, subject) === key) return email;
  }
  return null;
}

async function signInWith(
  world: SignInWorld,
  device: ActorState,
  method: Method
): Promise<boolean> {
  const provider = OAUTH_PROVIDER_IDS.find((id) => id === method.provider);
  if (provider !== undefined) {
    const email = await emailAt(world, provider, method.key);
    if (email === null) return false;
    device.answers = { email, consent: 'allow', emailChoice: 'share' };
    await runClient(device, () => device.port.signIn(provider));
    return true;
  }
  if (method.provider === 'passkey')
    return await signInWithPasskeyKept(
      device,
      [...world.clients.values()],
      method.key.slice('passkey|'.length)
    );
  if (method.email === null) return false;
  const { email } = method;
  await runClient(device, () => device.port.requestEmailLink(email));
  const mail = world.store.inbox.latest(email);
  await runClient(device, () =>
    device.port.signInWithEmailLink(mail?.link ?? '')
  );
  return true;
}

export async function recover(world: SignInWorld): Promise<void> {
  const { notices, server, devices, clients, store } = world;
  server.calm();
  store.mail.available = true;
  for (const provider of OAUTH_PROVIDER_IDS)
    if (store.idps[provider].faults() !== NO_PROVIDER_FAULTS)
      setFaultsFlow(world, provider, null);
  for (const { link, clock } of devices.values()) {
    link.calm();
    clock.aheadMs = 0;
  }
  for (const actor of clients.values()) actor.online = true;
  notices.hold(false);
  for (const notice of notices.waiting.splice(0))
    await deliverNotice(world, notice);
  await world.session.advanceTime(SIGN_OUTS_ARRIVE_MS);
  await lookAround(world);
}

export async function lockedOut(world: SignInWorld): Promise<string | null> {
  const { methods } = await lookAround(world);
  for (const method of methods.values()) {
    const device = newDevice(world);
    if (!(await signInWith(world, device, method))) continue;
    const account = await sessionUserOf(world, device);
    if (account !== method.account)
      return `${method.key} gets into ${String(account)}, not ${method.account}: ${JSON.stringify(device.last)}`;
  }
  return null;
}

export async function shownWrongly(world: SignInWorld): Promise<string | null> {
  for (const actor of world.clients.values()) {
    await actor.port.session.refresh();
    const shown =
      actor.port.session.getSnapshot().session?.externalUserId ?? null;
    const granted = await sessionUserOf(world, actor);
    if (shown !== granted)
      return `${actor.id} shows ${String(shown)}, the server grants ${String(granted)}`;
  }
  return null;
}

export function unfinishedSignOut(
  { facts }: SignInWorld,
  { open, retiring }: Snapshot
): string | null {
  for (const token of facts.signedOut) {
    const account = open.get(token);
    if (account !== undefined)
      return `a signed-out device still opens ${account}`;
    if (retiring.has(token)) return 'a sign-out is still waiting to be sent';
  }
  return null;
}

export function forwardingShownWrongly(
  { facts }: SignInWorld,
  { methods }: Snapshot
): string | null {
  for (const { key, row, hidden, forwarded } of methods.values()) {
    const chosen = facts.forwarding.get(row);
    if (hidden && chosen !== undefined && chosen !== forwarded)
      return `${key}: forwarding at Apple is ${String(chosen)}, shown is ${String(forwarded)}`;
  }
  return null;
}
