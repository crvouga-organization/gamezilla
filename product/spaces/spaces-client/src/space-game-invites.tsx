import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  useContext,
} from 'solid-js';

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
  createEffect(offer, (current) => {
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
