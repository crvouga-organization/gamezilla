import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show, useContext } from 'solid-js';
import { PlayClock } from '../game-clock/index';
import styles from '../game-screen/game-screen.module.css';

function GameFacts(props: {
  children: JSX.Element;
  testId?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <span
      class={styles['terms']}
      data-testid={props.testId}
      {...dataAttrs({ component: 'GameFacts', ...props.dataSet })}
    >
      {props.children}
    </span>
  );
}

function GameFact(props: {
  label: JSX.Element;
  wrap?: boolean;
  testId?: string | undefined;
}): JSX.Element {
  return (
    <span
      data-wrap={props.wrap ? 'true' : undefined}
      class={`text textCaption ${styles['fact']}`}
      data-testid={props.testId}
      {...dataAttrs({ component: 'GameFact' })}
    >
      {props.label}
    </span>
  );
}

type Terms = {
  minutes: number;
  increment: number;
  target?: string | undefined;
  variant?: string | undefined;
};
function TimeControlFact(props: { readonly status: Terms }): JSX.Element {
  return (
    <Show
      when={props.status.minutes === 0 ? props.status.target : undefined}
      fallback={
        <GameFact
          label={
            <Show
              when={props.status.minutes > 0}
              fallback={<Trans>Untimed</Trans>}
            >
              {props.status.minutes}+{props.status.increment}
            </Show>
          }
        />
      }
    >
      {(target) => (
        <GameFact wrap label={target()} testId="game-session-target" />
      )}
    </Show>
  );
}

/**
 * A table game's terms under its title (`Unrated · Untimed`), naming the rule
 * variant when there is one (`Unrated · Chess960 · 5+0`). The terms are
 * plain secondary text with a dot between them, never a filled pill, so
 * nothing about them looks pressable.
 */
export function SessionTerms(props: {
  readonly status: Terms | null;
}): JSX.Element {
  const clock = useContext(PlayClock);
  if (clock)
    createSteadyEffect(
      () =>
        props.status
          ? `${props.status.minutes}+${props.status.increment}`
          : undefined,
      (control) => {
        clock.setSession(control);
      }
    );
  return (
    <Show when={props.status}>
      {(status) => (
        <GameFacts>
          <GameFact
            label={<Trans>Unrated</Trans>}
            testId="game-session-unrated"
          />
          <Show when={status().variant}>
            {(variant) => (
              <GameFact label={variant()} testId="game-session-variant" />
            )}
          </Show>
          <TimeControlFact status={status()} />
        </GameFacts>
      )}
    </Show>
  );
}

/** A match's terms under its title (`Rated · 5+0`, `Casual · First to 11`). */
export function MatchTerms(props: {
  readonly clock: string | undefined;
  readonly target: string | undefined;
  /** Whether the match moves ratings; rated unless it says otherwise. */
  readonly stakes?: 'casual' | 'rated' | undefined;
}): JSX.Element {
  return (
    <GameFacts>
      <GameFact
        label={
          <Show
            when={props.stakes === 'casual'}
            fallback={<Trans>Rated</Trans>}
          >
            <Trans>Casual</Trans>
          </Show>
        }
        testId="multiplayer-stakes-shown"
      />
      <Show
        when={props.clock}
        fallback={
          <Show when={props.target}>
            {(target) => (
              <GameFact wrap label={target()} testId="multiplayer-target" />
            )}
          </Show>
        }
      >
        {(clock) => (
          <GameFact label={clock()} testId="multiplayer-time-control" />
        )}
      </Show>
    </GameFacts>
  );
}
