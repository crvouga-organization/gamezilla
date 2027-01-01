import { createSteadyEffect } from '@platform/clock-client/steady';
import type { HeldPush, PushPort } from '@platform/device-shared/push';
import type { PushAddress } from '@product/notifications-push-shared/push-address';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';

export type PushState = 'checking' | 'needs-install' | 'blocked' | 'off' | 'on';

type PushChange = 'on' | 'off' | 'everywhere';

export type PushSwitch = {
  readonly otherDevices?: Accessor<boolean>;
  readonly quiet?: {
    readonly zone: Accessor<string | undefined>;
    readonly change: (zone: string | null) => Promise<void>;
  };
  readonly state: Accessor<PushState>;
  readonly on: Accessor<boolean>;
  readonly neverAsked: Accessor<boolean>;
  readonly pending?: Accessor<PushChange | null>;
  readonly failed: Accessor<boolean>;
  readonly failedEverywhere?: Accessor<boolean>;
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
  let changes = 0;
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
    look: async (): Promise<void> => {
      const before = changes;
      const held = await port.held();
      if (before !== changes) return;
      facts.setConsent(port.consent());
      facts.setHeld(held);
    },
    renew: () => {
      changes += 1;
      return register(true);
    },
    turnOn: async (): Promise<void> => {
      changes += 1;
      const answer = await port.askConsent();
      facts.setConsent(answer);
      if (answer === 'granted') await register(false);
    },
    turnOff: async (everywhere: boolean): Promise<void> => {
      const server = untrack(facts.known);
      await deps.turnOff(everywhere);
      changes += 1;
      if (server !== null)
        facts.setTold({ ...server, endpoint: null, turnedOn: false });
      await giveUp();
    },
  };
}

export function createPushSwitch(deps: PushSwitchDeps): PushSwitch {
  const facts = createPushFacts(deps);
  const { look, renew, turnOn, turnOff } = pushSteps(deps, facts);
  const [pending, setPending] = createSignal<PushChange | null>(null);
  const [failed, setFailed] = createSignal(false);
  const [failedEverywhere, setFailedEverywhere] = createSignal(false);
  let inFlight = false;
  let renewed = false;

  const change = async (on: boolean, everywhere = false): Promise<void> => {
    if (inFlight) return;
    inFlight = true;
    const target = on ? 'on' : everywhere ? 'everywhere' : 'off';
    const setFailure =
      target === 'everywhere' ? setFailedEverywhere : setFailed;
    setFailure(false);
    setPending(target);
    try {
      await (on ? turnOn() : turnOff(everywhere));
      if (target === 'everywhere') setFailed(false);
    } catch {
      setFailure(true);
    } finally {
      inFlight = false;
      setPending(null);
    }
  };
  createSteadyEffect(
    () => deps.upToDate() && pending() === null && facts.lost(),
    (lost) => {
      if (!lost || renewed) return;
      renewed = true;
      void renew().catch(() => undefined);
    }
  );
  void look().catch(() => facts.setHeld(null));
  return {
    state: facts.state,
    on: () => {
      const target = pending();
      if (target === 'on' || target === 'off') return target === 'on';
      return facts.state() === 'on';
    },
    neverAsked: () => facts.consent() === 'default',
    pending,
    failed,
    failedEverywhere,
    change,
    look,
  };
}
