import { componentId } from '@pkgs/ui-root-shared-ts/component-id';
import type { ColorTone } from '@pkgs/ui-root-shared-ts/token-names';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  Match,
  Show,
  Switch,
  useContext,
} from 'solid-js';
import { spaced } from '../layout-classes';
import type { TextAlign, TextLines } from '../text-classes';
import { textStyleClass } from '../text-classes';

export type HeadingSize =
  | 'displayXl'
  | 'stat'
  | 'title'
  | 'heading'
  | 'label'
  | 'sectionLabel';

export type HeadingProps = {
  /** Text content. Never a layout component. */
  children?: JSX.Element | undefined;
  /** Visual size; the level's default when unset. */
  size?: HeadingSize | undefined;
  tone?: ColorTone | undefined;
  align?: TextAlign | undefined;
  /** Clamp to this many lines. */
  lines?: TextLines | undefined;
  /** Hold room for this many lines while the words are still on their way. */
  holds?: TextLines | undefined;
  /** Scoreboard figures: ratings, clocks, prices, counts. */
  numeral?: boolean | undefined;
  id?: string | undefined;
  /** Rendered as `data-testid`. */
  testId?: string | undefined;
  'aria-label'?: string | undefined;
};

const SIZE: Readonly<Record<HeadingSize, string>> = {
  displayXl: 'text textDisplayXl',
  stat: 'text textStat',
  title: 'text textTitle',
  heading: 'text textHeading',
  label: 'text textLabel',
  sectionLabel: 'text textSectionLabel',
};

function headingClass(fallback: HeadingSize, heading: HeadingProps): string {
  return spaced([SIZE[heading.size ?? fallback], textStyleClass(heading)]);
}

/**
 * `H1`–`H6` -- headings. The component is the outline level; `size` is how
 * big it looks, and the two never have to agree: an `H2` can wear `label`
 * in a dense panel, an `H1` can wear `heading` in a dialog.
 *
 * | Level | Default `size` | Text style |
 * | --- | --- | --- |
 * | `H1` | `title` | display 28/36, Fredoka 600 |
 * | `H2`, `H3` | `heading` | title 18/24, Fredoka 600 |
 * | `H4`–`H6` | `label` | body-strong 16/24, Nunito Sans 700 |
 *
 * `displayXl` (display-xl 40/44) is the one headline of an outcome ("You
 * win"); `stat` (20/28, Nunito Sans 700, tabular) is a number that heads a tile;
 * `sectionLabel` (14/20, Nunito Sans 700) labels a group of rows or cards on a
 * page, the same label a `MenuSection` draws.
 *
 * One `H1` per screen, and levels never skip. Children are text content;
 * a run inside a heading keeps its type with `<Text variant="inherit">`.
 *
 * @example
 * ```tsx
 * <H1>{t`Puzzles`}</H1>
 * <H2 size="heading" lines={1}>{sectionTitle()}</H2>
 * ```
 */
export function H1(props: HeadingProps): JSX.Element {
  return (
    <h1
      class={headingClass('title', props)}
      id={props.id}
      data-testid={props.testId}
      data-component={componentId('H1')}
      aria-label={props['aria-label']}
    >
      {props.children}
    </h1>
  );
}

export function H2(props: HeadingProps): JSX.Element {
  return (
    <h2
      class={headingClass('heading', props)}
      id={props.id}
      data-testid={props.testId}
      data-component={componentId('H2')}
      aria-label={props['aria-label']}
    >
      {props.children}
    </h2>
  );
}

export function H3(props: HeadingProps): JSX.Element {
  return (
    <h3
      class={headingClass('heading', props)}
      id={props.id}
      data-testid={props.testId}
      data-component={componentId('H3')}
      aria-label={props['aria-label']}
    >
      {props.children}
    </h3>
  );
}

export function H4(props: HeadingProps): JSX.Element {
  return (
    <h4
      class={headingClass('label', props)}
      id={props.id}
      data-testid={props.testId}
      data-component={componentId('H4')}
      aria-label={props['aria-label']}
    >
      {props.children}
    </h4>
  );
}

export function H5(props: HeadingProps): JSX.Element {
  return (
    <h5
      class={headingClass('label', props)}
      id={props.id}
      data-testid={props.testId}
      data-component={componentId('H5')}
      aria-label={props['aria-label']}
    >
      {props.children}
    </h5>
  );
}

export function H6(props: HeadingProps): JSX.Element {
  return (
    <h6
      class={headingClass('label', props)}
      id={props.id}
      data-testid={props.testId}
      data-component={componentId('H6')}
      aria-label={props['aria-label']}
    >
      {props.children}
    </h6>
  );
}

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

const PLACED = { 1: H1, 2: H2, 3: H3, 4: H4 };

export type HeadingPlan = Pick<
  HeadingProps,
  'size' | 'tone' | 'lines' | 'align' | 'numeral'
> & { outline: 'place' | 'part' };

export function PlacedHeading(props: {
  readonly plan: HeadingPlan;
  readonly testId?: string | undefined;
  readonly children: HeadingProps['children'];
}): JSX.Element {
  const inherited = useOutlineLevel();
  const level = () => (props.plan.outline === 'place' ? 1 : inherited());
  return (
    <Show when={PLACED[level()]} keyed>
      {(Host) => (
        <Host
          size={props.plan.size}
          lines={props.plan.lines}
          numeral={props.plan.numeral}
          align={props.plan.align}
          tone={props.plan.tone}
          testId={props.testId}
        >
          {props.children}
        </Host>
      )}
    </Show>
  );
}
