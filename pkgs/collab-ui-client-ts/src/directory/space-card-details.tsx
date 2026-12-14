import {
  deferredComponent,
  deferredModule,
} from '@pkgs/async-root-client-ts/deferred-component';
import {
  type Accessor,
  type Component,
  createComponent,
  createSignal,
  onSettled,
} from 'solid-js';
import type { JSX } from '@solidjs/web';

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
type CardSlotName =
  | 'SpaceCardFacts'
  | 'SpaceCardActionsBar'
  | 'SpaceCardActionsMenu';

function createCardSlot<K extends CardSlotName>(name: K) {
  const Deferred = deferredComponent(loadSpaceCardActions, name, {
    fallback: () => null,
  });
  const Render = (
    props: Parameters<CardActionsModule[K]>[0]
  ): JSX.Element => {
    const resolved = SPACE_CARD_ACTIONS.peek();
    if (resolved !== undefined) {
      return createComponent(
        resolved[name] as Component<typeof props>,
        props
      );
    }
    return createComponent(Deferred as Component<typeof props>, props);
  };
  return Object.assign(Render as unknown as CardActionsModule[K], {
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

export const DeferredSpaceCardFacts = createCardSlot('SpaceCardFacts');

export const DeferredSpaceCardActionsBar = createCardSlot(
  'SpaceCardActionsBar'
);

export const DeferredSpaceCardActionsMenu = createCardSlot(
  'SpaceCardActionsMenu'
);
