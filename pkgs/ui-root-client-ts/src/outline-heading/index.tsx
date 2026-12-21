import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  Match,
  Switch,
  useContext,
} from 'solid-js';

export type OutlineLevel = 2 | 3 | 4;

const underPlaceTitle: Accessor<OutlineLevel> = () => 2;
const OutlineLevelContext =
  createContext<Accessor<OutlineLevel>>(underPlaceTitle);

/**
 * The level of a heading here. A screen's title is level 1, so the headings
 * right under it are 2; a dialog's title is 2 and its sections are 3.
 */
export function useOutlineLevel(): Accessor<OutlineLevel> {
  return useContext(OutlineLevelContext);
}

/**
 * Content whose headings sit one level under a heading drawn above it. While
 * `titled` is false nothing names the group, so the level stays.
 */
export function OutlineBranch(props: {
  readonly titled?: boolean | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const parent = useOutlineLevel();
  const level: Accessor<OutlineLevel> = () => {
    if (props.titled === false) return parent();
    return parent() === 2 ? 3 : 4;
  };
  return (
    <OutlineLevelContext value={level}>{props.children}</OutlineLevelContext>
  );
}

/** Content of a dialog, whose title is always level 2 wherever it was opened. */
export function OutlineDialog(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <OutlineLevelContext value={() => 3}>{props.children}</OutlineLevelContext>
  );
}

/**
 * A heading whose level follows from where it is, so a screen's outline never
 * skips a level (WCAG 1.3.1, technique G141). It has no level to choose.
 */
export function OutlineHeading(props: {
  readonly class: string;
  readonly id?: string | undefined;
  readonly component?: string | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const level = useOutlineLevel();
  return (
    <Switch>
      <Match when={level() === 2}>
        <h2 id={props.id} class={props.class} data-component={props.component}>
          {props.children}
        </h2>
      </Match>
      <Match when={level() === 3}>
        <h3 id={props.id} class={props.class} data-component={props.component}>
          {props.children}
        </h3>
      </Match>
      <Match when={level() === 4}>
        <h4 id={props.id} class={props.class} data-component={props.component}>
          {props.children}
        </h4>
      </Match>
    </Switch>
  );
}
