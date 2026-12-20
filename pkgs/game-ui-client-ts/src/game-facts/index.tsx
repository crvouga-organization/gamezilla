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

export function SessionTerms(props: {
  readonly status: Terms | null;
}): JSX.Element {
  return (
    <Show when={props.status}>
      {(status) => (
        <GameFacts>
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
