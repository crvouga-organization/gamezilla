import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  useContext,
} from 'solid-js';

export type SpaceManagementPage =
  | { readonly area: 'people' | 'invite'; readonly tab: 'people' }
  | {
      readonly area: 'settings';
      readonly tab: 'general' | 'sound' | 'people';
    };

export const SPACE_SETTINGS_HOME: Readonly<
  Record<'manager' | 'member', SpaceManagementPage>
> = {
  manager: { area: 'settings', tab: 'general' },
  member: { area: 'settings', tab: 'sound' },
};

function managementState(spaceId: () => string) {
  return createSteadySignal(spaceId, (): SpaceManagementPage | null => null);
}

const Management = createContext<ReturnType<typeof managementState>>();

export function SpaceManagementProvider(props: {
  readonly spaceId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const state = managementState(() => props.spaceId);
  return <Management value={state}>{props.children}</Management>;
}

export function useSpaceManagement() {
  return useContext(Management);
}

type GameInvites = {
  readonly players: readonly { person: string; disabled: boolean }[];
  readonly disabled: boolean;
  readonly invite: (id: string) => Promise<void>;
};

function inviteState() {
  return createSignal<GameInvites | null>(null);
}

const Invites = createContext<ReturnType<typeof inviteState> | null>(null);

/** The current game supplies actions to the space's People sheet. */
export function SpaceGameInvites(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const state = inviteState();
  return <Invites value={state}>{props.children}</Invites>;
}

export function useOfferGameInvites(offer: Accessor<GameInvites | null>) {
  const state = useContext(Invites);
  if (!state) return;
  const [, set] = state;
  createSteadyEffect(offer, (current) => {
    set(current);
    return () => {
      set((previous) => (previous === current ? null : previous));
    };
  });
}

export function useSpaceGameInvites() {
  const state = useContext(Invites);
  return () => state?.[0]() ?? null;
}
