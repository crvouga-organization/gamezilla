import { createSteadyEffect } from '@platform/clock-client/steady';
import type { HeldPush, PushPort } from '@platform/device-shared/push';
import type { PushAddress } from '@product/notifications-push-shared/push-address';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';

export type PushState = 'checking' | 'needs-install' | 'blocked' | 'off' | 'on';

export type PushSwitch = {
  readonly otherDevices?: Accessor<boolean>;
  readonly quiet?: {
    readonly zone: Accessor<string | undefined>;
    readonly change: (zone: string | null) => Promise<void>;
  };
  readonly state: Accessor<PushState>;
  readonly on: Accessor<boolean>;
  readonly neverAsked: Accessor<boolean>;
  readonly failed: Accessor<boolean>;
  readonly change: (on: boolean, everywhere?: boolean) => Promise<void>;
  readonly look: () => Promise<void>;
};

export type OfferedPush = {
  readonly serverKey: string;
  readonly endpoint: string | null;
  readonly turnedOn: boolean;
  readonly otherDevices?: boolean | undefined;
  readonly quietZone?: string | undefined;
};

export type PushSwitchDeps = {
  readonly port: PushPort;
  readonly setup: Accessor<OfferedPush | null>;
  readonly upToDate: Accessor<boolean>;
  readonly turnOn: (
    address: PushAddress & { readonly renewal: boolean }
  ) => Promise<void>;
  readonly turnOff: (everywhere: boolean) => Promise<void>;
};

function sameSetup(a: OfferedPush | null, b: OfferedPush | null): boolean {
  return (
    a?.serverKey === b?.serverKey &&
    a?.endpoint === b?.endpoint &&
    a?.turnedOn === b?.turnedOn
  );
}

function createPushFacts({ port, setup }: PushSwitchDeps) {
  const answered = createMemo(setup, { equals: sameSetup });
  const [told, setTold] = createSignal<OfferedPush | null>(null);
  const [consent, setConsent] = createSignal(port.consent());
  const [held, setHeld] = createSignal<HeldPush | null | undefined>(undefined);
  const known = (): OfferedPush | null => told() ?? answered();
  const state = createMemo((): PushState => {
    if (port.needsInstall) return 'needs-install';
    if (consent() === 'denied') return 'blocked';
    const server = known();
    const browser = held();
    if (server === null || browser === undefined) return 'checking';
    return consent() === 'granted' &&
      browser?.endpoint === server.endpoint &&
      browser?.serverKey === server.serverKey
      ? 'on'
      : 'off';
  });
  const lost = (): boolean =>
    state() === 'off' && consent() === 'granted' && known()?.turnedOn === true;
  createSteadyEffect(answered, () => {
    setTold(null);
  });
  return { state, lost, known, consent, setConsent, setHeld, setTold };
}

function pushSteps(
  deps: PushSwitchDeps,
  facts: ReturnType<typeof createPushFacts>
) {
  const { port } = deps;
  const giveUp = async (): Promise<void> => {
    await port.release().catch(() => undefined);
    facts.setHeld(null);
  };
  const register = async (renewal: boolean): Promise<void> => {
    const server = untrack(facts.known);
    if (server === null) return;
    const { serverKey, endpoint, turnedOn } = server;
    if (turnedOn && endpoint === null) await giveUp();
    const address = await port.take(serverKey);
    await deps.turnOn({ ...address, renewal });
    facts.setHeld(address);
    if (!renewal)
      facts.setTold({ serverKey, endpoint: address.endpoint, turnedOn: true });
  };
  return {
    renew: () => register(true),
    turnOn: async (): Promise<void> => {
      const answer = await port.askConsent();
      facts.setConsent(answer);
      if (answer === 'granted') await register(false);
    },
    turnOff: async (everywhere: boolean): Promise<void> => {
      const server = untrack(facts.known);
      await deps.turnOff(everywhere);
      if (server !== null)
        facts.setTold({ ...server, endpoint: null, turnedOn: false });
      await giveUp();
    },
  };
}

export function createPushSwitch(deps: PushSwitchDeps): PushSwitch {
  const { port } = deps;
  const facts = createPushFacts(deps);
  const { renew, turnOn, turnOff } = pushSteps(deps, facts);
  const [wanted, setWanted] = createSignal<boolean | null>(null);
  const [failed, setFailed] = createSignal(false);
  let changes = 0;
  let renewed = false;

  const change = async (on: boolean, everywhere = false): Promise<void> => {
    if (wanted() !== null) return;
    changes += 1;
    setFailed(false);
    setWanted(on);
    try {
      await (on ? turnOn() : turnOff(everywhere));
    } catch {
      setFailed(true);
    } finally {
      setWanted(null);
    }
  };
  const look = async (): Promise<void> => {
    const before = changes;
    const held = await port.held();
    if (before !== changes) return;
    facts.setConsent(port.consent());
    facts.setHeld(held);
  };
  createSteadyEffect(
    () => deps.upToDate() && wanted() === null && facts.lost(),
    (lost) => {
      if (!lost || renewed) return;
      renewed = true;
      changes += 1;
      void renew().catch(() => undefined);
    }
  );
  void look().catch(() => facts.setHeld(null));
  return {
    state: facts.state,
    on: () => wanted() ?? facts.state() === 'on',
    neverAsked: () => facts.consent() === 'default',
    failed,
    change,
    look,
  };
}
