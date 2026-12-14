import {
  deferredComponent,
  deferredModule,
} from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createComponent,
  createSignal,
  onSettled,
} from 'solid-js';

export {
  hasSpaceCardFacts,
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
} from './space-card-types';

const SPACE_CARD_ACTIONS = deferredModule(() => import('./space-card-actions'));
const loadSpaceCardActions = SPACE_CARD_ACTIONS.load;

export const preloadSpaceCards = SPACE_CARD_ACTIONS.load;

type CardActionsModule = NonNullable<
  ReturnType<typeof SPACE_CARD_ACTIONS.peek>
>;

function createCardSlot<Props extends object>(
  deferred: (props: Props) => JSX.Element,
  pick: (mod: CardActionsModule) => (props: Props) => JSX.Element
) {
  const Render = (props: Props): JSX.Element => {
    const resolved = SPACE_CARD_ACTIONS.peek();
    if (resolved !== undefined) {
      return createComponent(pick(resolved), props);
    }
    return createComponent(deferred, props);
  };
  return Object.assign(Render, {
    preload: loadSpaceCardActions,
  });
}

export function useSpaceCardsComplete(): Accessor<boolean> {
  const [complete, setComplete] = createSignal(
    SPACE_CARD_ACTIONS.peek() !== undefined
  );
  onSettled(() => {
    const settled = (): void => {
      setComplete(true);
    };
    SPACE_CARD_ACTIONS.load().then(settled, settled);
  });
  return complete;
}

export const DeferredSpaceCardFacts = createCardSlot(
  deferredComponent(loadSpaceCardActions, 'SpaceCardFacts', {
    fallback: () => null,
  }),
  (mod) => mod.SpaceCardFacts
);

export const DeferredSpaceCardActionsBar = createCardSlot(
  deferredComponent(loadSpaceCardActions, 'SpaceCardActionsBar', {
    fallback: () => null,
  }),
  (mod) => mod.SpaceCardActionsBar
);

export const DeferredSpaceCardActionsMenu = createCardSlot(
  deferredComponent(loadSpaceCardActions, 'SpaceCardActionsMenu', {
    fallback: () => null,
  }),
  (mod) => mod.SpaceCardActionsMenu
);
