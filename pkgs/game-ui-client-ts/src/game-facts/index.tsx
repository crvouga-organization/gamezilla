import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './game-facts.module.css';

/**
 * `GameFacts` + `GameFact` -- a game's settings as one quiet line of words
 * (`Unrated · Untimed`, `Rated · 5+0`): plain secondary text with a dot
 * between facts, never a filled pill, so nothing about it looks pressable.
 * The same line sits beside a game's title and above a search's command,
 * so a setting reads the same wherever it is said.
 *
 * @example
 * ```tsx
 * <GameFacts>
 *   <GameFact label="Unrated" />
 *   <GameFact label="Untimed" />
 * </GameFacts>
 * ```
 */
export function GameFacts(props: {
  children: JSX.Element;
  testId?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <span
      class={styles['facts']}
      data-testid={props.testId}
      {...dataAttrs({ component: 'GameFacts', ...props.dataSet })}
    >
      {props.children}
    </span>
  );
}

/** One fact in a `GameFacts` line. */
export function GameFact(props: {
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
 * A table game's terms under its title (`Unrated · Untimed`). `opponent`
 * names who the viewer plays when no seat on the stage says it (a bot and
 * its level: `Against Bot (hard)`), so who is across the table is never
 * left out.
 */
export function SessionTerms(props: {
  readonly status: Terms | null;
  readonly opponent?: string | null | undefined;
}): JSX.Element {
  return (
    <Show when={props.status}>
      {(status) => (
        <GameFacts>
          <Show when={props.opponent}>
            {(opponent) => (
              <GameFact
                wrap
                label={<Trans>Against {opponent()}</Trans>}
                testId="game-session-opponent"
              />
            )}
          </Show>
          <GameFact
            label={<Trans>Unrated</Trans>}
            testId="game-session-unrated"
          />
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
