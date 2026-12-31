import { identityKey } from '@platform/sign-in-inhouse-harness/model';
import {
  lastPasskeyOf,
  recoveryCodeTold,
} from '@platform/sign-in-inhouse-harness/passkey-flows';
import { seenIdentity } from '@platform/sign-in-inhouse-harness/provider-grants';
import type { ActorState } from '@platform/sign-in-inhouse-harness/types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Action } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type fc from 'fast-check';
import type { ProviderStepArgs } from './sign-in-people';
import { type Act, NO_ACT } from './sign-in-record';
import { type Device, type SignInWorld, undertake } from './sign-in-world';

type Described<A> = (
  world: SignInWorld,
  args: A,
  actor: ActorState
) => Promise<Partial<Act>> | Partial<Act>;

type TicketUse = 'prepared' | 'spent';

function noteTicket(
  use: TicketUse,
  { trouble: { round } }: SignInWorld,
  device: Device,
  actor: ActorState
): void {
  const answer = actor.last?.kind;
  if (use === 'spent' && (answer === 'ok' || answer === 'error')) {
    actor.ticket = null;
    device.unsure = device.clock.aheadMs !== 0;
    return;
  }
  const isAlone = round?.busy.size === 1 && !round.disturbed;
  if (!isAlone) device.unsure = true;
}

export function onDevice<A>(
  name: string,
  deviceOf: (args: A) => string,
  how: {
    readonly describe: Described<A>;
    readonly perform: (
      world: SignInWorld,
      args: A,
      actor: ActorState
    ) => Promise<void>;
    readonly sample: (world: SignInWorld) => fc.Arbitrary<A>;
    readonly enabled?: (world: SignInWorld) => boolean;
    readonly possible?: (
      world: SignInWorld,
      args: A,
      actor: ActorState
    ) => boolean;
    readonly amend?: (actor: ActorState) => Partial<Act>;
    readonly registers?: true;
    readonly ticket?: TicketUse;
    readonly weight?: number | ((world: SignInWorld) => number);
  }
): Action<SignInWorld, [A]> {
  return defineAction<SignInWorld, [A]>({
    name,
    ...(how.enabled === undefined ? {} : { enabled: how.enabled }),
    weight: how.weight ?? 1,
    sample: (world) => gen(how.sample(world)),
    act: async (world, args) => {
      const id = deviceOf(args);
      const device = world.devices.get(id);
      const actor = world.clients.get(id);
      if (device === undefined || actor === undefined) return;
      const kept = lastPasskeyOf(actor);
      await undertake(world, {
        device: id,
        amend: () => ({
          ...how.amend?.(actor),
          ...(how.registers === true ? registered(actor, kept) : {}),
        }),
        unpredictable: how.ticket !== undefined && device.unsure,
        describe: async () => ({
          ...NO_ACT,
          device: id,
          ...(await how.describe(world, args, actor)),
        }),
        perform: async () => {
          actor.last = null;
          if (how.possible?.(world, args, actor) === false) return false;
          await how.perform(world, args, actor);
          if (how.ticket !== undefined)
            noteTicket(how.ticket, world, device, actor);
          return reportedSuccess(actor);
        },
      });
    },
  });
}

export function passkeyKey(id: string | null): string | null {
  return id === null ? null : identityKey('passkey', id);
}

function registered(actor: ActorState, before: string | null): Partial<Act> {
  const now = lastPasskeyOf(actor);
  return {
    ...(now === before ? {} : { proves: passkeyKey(now) }),
    told: reportedSuccess(actor) ? recoveryCodeTold(actor) : null,
  };
}

function reportedSuccess({ last }: ActorState): boolean {
  return last?.kind === 'ok';
}

export async function provenBy(
  { store, proofs }: SignInWorld,
  { provider, answers }: ProviderStepArgs
): Promise<string | null> {
  const place = `${provider} ${answers.email}`;
  const known = proofs.get(place);
  if (known !== undefined) return known;
  const seen = await seenIdentity(store, provider, answers);
  const proof = seen === null ? null : identityKey(seen.provider, seen.sub);
  proofs.set(place, proof);
  return proof;
}

export function parkedOn(
  { model }: SignInWorld,
  token: string | null
): Pick<Act, 'joins' | 'question'> {
  const parked = token === null ? undefined : model.pendings.get(token);
  return {
    question: token,
    joins:
      parked === undefined
        ? null
        : identityKey(parked.identity.provider, parked.identity.sub),
  };
}

export const clientOf = ({ clientId }: { readonly clientId: string }) =>
  clientId;
export const itself = (id: string) => id;
