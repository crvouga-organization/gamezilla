import { createSteadyEffect } from '@platform/clock-client/steady';
import { formatCompactNumber } from '@platform/intl-format-client/compact-number';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { EyeIcon } from '@platform/ui-client/icons';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, Show, useContext } from 'solid-js';

const EYE_SIZE = 'sm';

export type GameWatcherCountProps = {
  /** The number of people watching. */
  value: number;
  /** What a listener hears instead of the eye and the short number. */
  label: string;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * Watching a game.
 *
 * - `GameWatcherCount`: how many people are watching, as an eye and a
 *   compact count (`12.4K`, the exact number on `data-value`) in a sunken
 *   round well. The caller names it (`12,400 watching`); the eye and the
 *   short number are for the eye only.
 * - `GameWatchingFooter`: the calm bar under a game that someone is only
 *   watching: an eye, the caller's words ("You're watching") and an
 *   optional action at the far edge ("Sit here").
 *
 * @example
 * ```tsx
 * <GameWatcherCount value={12_400} label="12,400 watching" />
 * <GameWatchingFooter title="You're watching" action={<Button title="Sit here" … />} />
 * ```
 */
export function GameWatcherCount(props: GameWatcherCountProps): JSX.Element {
  const { i18n } = useLingui();
  return (
    <span
      class="box inline-flex flex-row shrink-0 self-center items-center gap-1 rounded-full px-3 min-h-8 bg-surface-muted"
      data-value={String(props.value)}
      {...dataAttrs({ component: 'GameWatcherCount', ...props.dataSet })}
    >
      <span class="box flex-row items-center gap-1" aria-hidden="true">
        <EyeIcon size={EYE_SIZE} tone="secondary" />
        <span class="text textLabel textNumeral text-text-secondary whitespace-nowrap">
          {formatCompactNumber(props.value, i18n().locale)}
        </span>
      </span>
      <VisuallyHidden>{props.label}</VisuallyHidden>
    </span>
  );
}

export type GameWatchingFooterProps = {
  /** The caller's words: "You're watching". */
  title: JSX.Element;
  /** One quiet line under it: "Moves appear as they are played." */
  detail?: JSX.Element | undefined;
  /** At the far edge: the one thing a watcher can do. */
  action?: JSX.Element | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

export function GameWatchingFooter(
  props: GameWatchingFooterProps
): JSX.Element {
  return (
    <div
      class="box flex-row flex-wrap items-center gap-3 cardPaint px-4 py-3 min-w-0"
      {...dataAttrs({ component: 'GameWatchingFooter', ...props.dataSet })}
    >
      <span class="box shrink-0" aria-hidden="true">
        <EyeIcon size="md" tone="secondary" />
      </span>
      <div class="box flex-1 min-w-0 gap-1">
        <p class="text textLabel">{props.title}</p>
        <Show when={props.detail}>
          <p class="text textCaption">{props.detail}</p>
        </Show>
      </div>
      <Show when={props.action}>
        <div class="box flex-row items-center gap-2 shrink-0">
          {props.action}
        </div>
      </Show>
    </div>
  );
}

import { plural } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';

function frameWatchersLabel(count: number): string {
  return plural(count, {
    one: '# person watching',
    other: '# people watching',
  });
}
export function Viewers(props: { count: number }) {
  return (
    <Show when={props.count > 0}>
      <GameWatcherCount
        value={props.count}
        label={frameWatchersLabel(props.count)}
        dataSet={{ testid: 'game-session-watchers' }}
      />
    </Show>
  );
}
export function WatchingMatch() {
  return (
    <GameWatchingFooter
      title={<Trans>You're watching</Trans>}
      detail={<Trans>Moves appear as they are played.</Trans>}
      dataSet={{ testid: 'game-session-watching' }}
    />
  );
}

export const ReplayHost = createContext<{
  readonly active: () => boolean;
  readonly register: () => () => void;
} | null>(null);

export const OwnReview = createContext<{
  readonly offer: (open: () => void) => () => void;
  readonly begin: () => () => void;
} | null>(null);

export function useReviewOffer(review: () => (() => void) | undefined): void {
  const own = useContext(OwnReview);
  if (own)
    createSteadyEffect(review, (open) => (open ? own.offer(open) : undefined));
}

export function useOwnReview(reviewing: Accessor<boolean> = () => true): void {
  const own = useContext(OwnReview);
  if (own)
    createSteadyEffect(
      () => (reviewing() ? own : null),
      (current) => current?.begin()
    );
}
