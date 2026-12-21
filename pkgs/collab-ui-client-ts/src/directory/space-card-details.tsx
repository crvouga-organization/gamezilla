import {
  deferredComponent,
  deferredModule,
} from '@pkgs/async-root-client-ts/deferred-component';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useRelativeTimeLabel } from '@pkgs/ui-root-client-ts/relative-time';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createComponent,
  createEffect,
  createSignal,
  Show,
} from 'solid-js';
import {
  nonEmptyCardFact,
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
  SpaceCardTestIds,
} from './space-card-types';

export type { SpaceCardDetailsData, SpaceCardQuickActions };

const SPACE_CARD_ACTIONS = deferredModule(() => import('./space-card-actions'));
const loadSpaceCardActions = SPACE_CARD_ACTIONS.load;

export const preloadSpaceCards = SPACE_CARD_ACTIONS.load;

function SpaceStartedFact(props: {
  readonly spaceId: string;
  readonly at: string;
}): JSX.Element {
  const { t } = useLingui();
  const ago = useRelativeTimeLabel(() => props.at);
  return (
    <Narrative
      purpose="byline"
      testId={SpaceCardTestIds.startedAt(props.spaceId)}
    >
      {t`Started ${ago()}`}
    </Narrative>
  );
}

/**
 * When the space started, in words that keep counting ("Started 12m ago").
 * The last thing a card says: it only tells two similar spaces apart.
 */
export function SpaceCardStarted(props: {
  readonly space: SpaceCardDetailsData;
}): JSX.Element {
  return (
    <Show when={nonEmptyCardFact(props.space.startedAt)} keyed>
      {(at) => <SpaceStartedFact spaceId={props.space.spaceId} at={at} />}
    </Show>
  );
}

/** The game being played in the space, as part of the card's context line. */
export function SpaceCardGame(props: {
  readonly space: SpaceCardDetailsData;
}): JSX.Element {
  return (
    <Show when={nonEmptyCardFact(props.space.gameTitle)} keyed>
      {(title) => (
        <Phrase
          purpose="citation"
          testId={SpaceCardTestIds.game(props.space.spaceId)}
        >
          {title}
        </Phrase>
      )}
    </Show>
  );
}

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

export function useSpaceCardsComplete(
  enabled: Accessor<boolean> = () => true
): Accessor<boolean> {
  const [complete, setComplete] = createSignal(
    SPACE_CARD_ACTIONS.peek() !== undefined
  );
  const needsActions = () => !complete() && enabled();
  createEffect(needsActions, (active) => {
    if (!active) return;
    const settled = (): void => {
      setComplete(true);
    };
    void SPACE_CARD_ACTIONS.load().then(settled, settled);
  });
  return complete;
}

export const DeferredSpaceCardActionsMenu = createCardSlot(
  deferredComponent(loadSpaceCardActions, 'SpaceCardActionsMenu', {
    fallback: () => null,
  }),
  (mod) => mod.SpaceCardActionsMenu
);
