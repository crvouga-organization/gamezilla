import {
  deferredComponent,
  deferredModule,
} from '@pkgs/async-root-client-ts/deferred-component';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useRelativeTimeLabel } from '@pkgs/ui-root-client-ts/relative-time';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createComponent,
  createEffect,
  createSignal,
  Show,
} from 'solid-js';
import {
  hasSpaceCardFacts,
  nonEmptyCardFact,
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
} from './space-card-types';

export {
  hasSpaceCardFacts,
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
};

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
      testId={`space-lobby-started-at-${props.spaceId}`}
    >
      {t`Started ${ago()}`}
    </Narrative>
  );
}

/** Render a space card's deferred game title and start timestamp facts. */
export function DeferredSpaceCardFacts(props: {
  readonly space: SpaceCardDetailsData;
}): JSX.Element {
  const game = (): string | null => nonEmptyCardFact(props.space.gameTitle);
  const startedAt = (): string | null =>
    nonEmptyCardFact(props.space.startedAt);
  return (
    <Show when={game() !== null || startedAt() !== null}>
      <Section purpose="identity">
        <Show when={startedAt()} keyed>
          {(at) => <SpaceStartedFact spaceId={props.space.spaceId} at={at} />}
        </Show>
        <Show when={game()} keyed>
          {(title) => (
            <Narrative
              purpose="byline"
              testId={`space-lobby-game-${props.space.spaceId}`}
            >
              {title}
            </Narrative>
          )}
        </Show>
      </Section>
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
