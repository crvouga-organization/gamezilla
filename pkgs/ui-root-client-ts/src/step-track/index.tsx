import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { For, Show } from 'solid-js';
import { CheckIcon, ChevronRightIcon } from '../icons';
import { OutlineHeading } from '../outline-heading/index';
import { useUiCue } from '../theme-context/index';
import styles from './step-track.module.css';

export type StepTrackState = 'done' | 'current' | 'upcoming';

export type StepTrackStep = {
  readonly key: string;
  readonly label: string;
  readonly state: StepTrackState;
  readonly action?: JSX.Element | undefined;
  readonly note?: JSX.Element | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type StepTrackProps = {
  /** Names the sequence for assistive technology (`Steps to publish`). */
  readonly label: string;
  readonly steps: readonly StepTrackStep[];
  /**
   * Each state's word, read after the step's name (`Next`, `Done`,
   * `Locked`), so a step reads as one short line: number, name, state.
   */
  readonly stateNames: Readonly<Record<StepTrackState, string>>;
  readonly dataSet?: ComponentDataSet | undefined;
};

/**
 * `StepTrack` -- a short sequence of steps read in order, as one panel of
 * rows: each row a marker (a check once done, its number while it waits,
 * filled when it is the one next step), the step's name over its state
 * in a word, and its own action (a `Button`) at the row's end. A waiting step's action stands in for its
 * name, locked, so it still says what is missing when pressed. Steps keep their place (by position) as
 * their states change, so an action keeps its own state.
 */
export function StepTrack(props: StepTrackProps): JSX.Element {
  return (
    <div
      class={styles['frame']}
      {...dataAttrs({ component: 'StepTrack', ...props.dataSet })}
    >
      <ol
        class={`panel panelPlain ${styles['track']}`}
        aria-label={props.label}
      >
        <For keyed={false} each={props.steps}>
          {(step, index) => (
            <li
              class={`panelItem ${styles['step']}`}
              {...dataAttrs({ state: step().state, ...step().dataSet })}
              aria-current={step().state === 'current' ? 'step' : undefined}
            >
              <span class={styles['marker']} aria-hidden="true">
                <Show when={step().state === 'done'} fallback={index + 1}>
                  <CheckIcon size="sm" tone="inherit" bold />
                </Show>
              </span>
              <span class={styles['body']}>
                <Show
                  when={step().state === 'upcoming' && step().action}
                  fallback={<span class={styles['name']}>{step().label}</span>}
                >
                  <span class={styles['namedAction']}>{step().action}</span>
                </Show>
                <span class={styles['state']}>
                  {props.stateNames[step().state]}
                </span>
              </span>
              <Show when={step().state !== 'upcoming' && step().action}>
                <span class={styles['action']}>{step().action}</span>
              </Show>
              <Show when={step().note}>
                <span class={styles['note']}>{step().note}</span>
              </Show>
            </li>
          )}
        </For>
      </ol>
    </div>
  );
}

export type ProgressionListItem = {
  readonly key: string;
  readonly number: number;
  readonly title: JSX.Element;
  readonly description?: JSX.Element | undefined;
  readonly state: StepTrackState;
  readonly stateName?: string | undefined;
  readonly badge?: JSX.Element | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type ProgressionListProps = {
  readonly title?: JSX.Element | undefined;
  readonly summary?: JSX.Element | undefined;
  readonly items: readonly ProgressionListItem[];
  readonly dataSet?: ComponentDataSet | undefined;
};

function railUpperLit(
  prev: ProgressionListItem | undefined,
  current: ProgressionListItem
): 'done' | 'next' | undefined {
  if (prev?.state !== 'done') return undefined;
  if (current.state === 'done') return 'done';
  return current.state === 'current' ? 'next' : undefined;
}

function railLowerLit(
  current: ProgressionListItem,
  next: ProgressionListItem | undefined
): 'done' | undefined {
  if (!next || current.state !== 'done') return undefined;
  return next.state === 'done' || next.state === 'current' ? 'done' : undefined;
}

function ProgressionRowContent(props: {
  item: ProgressionListItem;
  prev: ProgressionListItem | undefined;
  next: ProgressionListItem | undefined;
  interactive: boolean;
}): JSX.Element {
  return (
    <>
      <span class={styles['railCell']}>
        <Show when={props.prev !== undefined}>
          <span
            class={styles['railUpper']}
            data-lit={railUpperLit(props.prev, props.item)}
          />
        </Show>
        <Show when={props.next !== undefined}>
          <span
            class={styles['railLower']}
            data-lit={railLowerLit(props.item, props.next)}
          />
        </Show>
        <span class={styles['railNode']} data-state={props.item.state}>
          <Show when={props.item.state === 'done'} fallback={props.item.number}>
            <CheckIcon size="sm" tone="inherit" bold />
          </Show>
        </span>
      </span>
      <span class={styles['railText']}>
        <span class={styles['railName']}>{props.item.title}</span>
        <Show when={props.item.description}>
          {(desc) => <span class={styles['railDescription']}>{desc()}</span>}
        </Show>
      </span>
      <span class={styles['railTrail']}>
        <Show when={props.item.badge}>
          {(badge) => <span class={styles['railBadge']}>{badge()}</span>}
        </Show>
        <Show when={props.item.stateName}>
          {(name) => <span class="sr-only">{name()}</span>}
        </Show>
        <Show when={props.interactive}>
          <ChevronRightIcon size="sm" tone="inherit" />
        </Show>
      </span>
    </>
  );
}

function ProgressionRow(props: {
  item: ProgressionListItem;
  prev: ProgressionListItem | undefined;
  next: ProgressionListItem | undefined;
}): JSX.Element {
  const cue = useUiCue();
  return (
    <li class={styles['railItem']}>
      <Show
        when={props.item.onPress}
        fallback={
          <div
            class={styles['railRow']}
            {...dataAttrs({
              component: 'ProgressionStep',
              state: props.item.state,
              interactive: 'false',
              ...props.item.dataSet,
            })}
            aria-current={props.item.state === 'current' ? 'step' : undefined}
          >
            <ProgressionRowContent
              item={props.item}
              prev={props.prev}
              next={props.next}
              interactive={false}
            />
          </div>
        }
      >
        {(press) => (
          <SdkButton
            type="button"
            class={`clickable clickableTint ${styles['railRow']}`}
            {...dataAttrs({
              component: 'ProgressionStep',
              state: props.item.state,
              interactive: 'true',
              ...props.item.dataSet,
            })}
            aria-current={props.item.state === 'current' ? 'step' : undefined}
            onClick={() => {
              cue(props.item.state === 'done' ? 'back' : 'forward');
              press()();
            }}
          >
            <ProgressionRowContent
              item={props.item}
              prev={props.prev}
              next={props.next}
              interactive
            />
          </SdkButton>
        )}
      </Show>
    </li>
  );
}

/**
 * `ProgressionList` -- an ordered sequence of tappable steps connected by a
 * vertical progression rail, showing completed checks, the highlighted active
 * step, and upcoming items in one calm panel. A step's marker is decorative:
 * a state the marker alone shows is said in words by its `stateName`, read
 * after the step and any `badge` without drawing a tag, so the words a person
 * sees stay together in the row's name.
 */
export function ProgressionList(props: ProgressionListProps): JSX.Element {
  return (
    <section
      class={styles['section']}
      {...dataAttrs({ component: 'ProgressionList', ...props.dataSet })}
    >
      <Show when={props.title !== undefined || props.summary !== undefined}>
        <div class={styles['sectionHeader']}>
          <Show when={props.title}>
            {(title) => (
              <OutlineHeading class={styles['sectionTitle'] ?? ''}>
                {title()}
              </OutlineHeading>
            )}
          </Show>
          <Show when={props.summary}>
            {(summary) => (
              <span class={styles['sectionMeta']}>{summary()}</span>
            )}
          </Show>
        </div>
      </Show>
      <ol class={`panel panelPlain ${styles['railList']}`}>
        <For each={props.items}>
          {(item, index) => (
            <ProgressionRow
              item={item}
              prev={props.items[index() - 1]}
              next={props.items[index() + 1]}
            />
          )}
        </For>
      </ol>
    </section>
  );
}
