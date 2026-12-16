import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { Common } from './collection-structure';
import { type EntryTopic, topics } from './collection-topics';
import { type EntrySubject, entryPolicy, type Tracking } from './structure-policy';

type Visit = {
  behavior: 'visit';
  href: string;
  /** Omit for native links. The router receives the same URL as the anchor. */
  navigate?: (href: string) => void;
  run?: never;
  expanded?: never;
};

type LocalActivation =
  | { behavior: 'read'; run?: never; href?: never; expanded?: never }
  | {
      behavior: 'open' | 'perform' | 'choose';
      run: () => void;
      href?: never;
      expanded?: never;
    }
  | { behavior: 'disclose'; expanded: boolean; run: () => void; href?: never };

type Activation =
  | (Visit & { whenAvailable?: never })
  | (LocalActivation & { navigate?: never; whenAvailable?: never })
  | {
      behavior: 'open' | 'perform' | 'choose';
      /** Render a read-only record while the domain capability is absent. */
      whenAvailable: (() => void) | undefined;
      run?: never;
      navigate?: never;
      href?: never;
      expanded?: never;
    };

type EntryIdentity =
  | {
      topic: EntryTopic | undefined;
      identity?: never;
      subject?: never;
    }
  | {
      topic?: never;
      identity?: JSX.Element;
      subject?: EntrySubject | undefined;
    };

type EntryProps = Common &
  EntryIdentity &
  Activation & {
    title: JSX.Element;
    description?: JSX.Element;
    value?: JSX.Element;
    valueKind?: 'timestamp' | 'details' | 'pending' | 'device' | 'progress';
    benefit?: true;
    control?: JSX.Element;
    secondaryAction?: JSX.Element;
    selected?: boolean | undefined;
    current?: boolean | undefined;
    consequence?: 'destructive' | undefined;
    disabled?: boolean | undefined;
    name?: LocalizedString | undefined;
    pressDataSet?: Tracking | undefined;
  };

function valueLines(kind: EntryProps['valueKind']): 2 | 4 | undefined {
  if (kind === 'device') return 4;
  return kind === 'details' || kind === 'timestamp' ? 2 : undefined;
}

function titleLines(props: EntryProps): 2 | undefined {
  return props.benefit || props.control !== undefined ? 2 : undefined;
}

/**
 * A row ends in one thing: its secondary action when it has one, otherwise
 * the chevron that says pressing it goes somewhere.
 * Use read for a record, or PreferenceToggle for a boolean preference.
 * For a destination, supply href and pass the router directly as navigate.
 * Omit navigate for native links. See diagnostics-section.tsx.
 * For open, choose or perform, use run for an unconditional action or
 * whenAvailable for a capability that may disappear. Keep independent
 * actions outside the primary target, and mark that target alone with
 * pressDataSet when a secondary action sits beside it. Use semantic-action for pending
 * operations, semantic-surface for confirmation and semantic-state for
 * loading, empty and recovery experiences.
 */
export function Entry(props: EntryProps): JSX.Element {
  const activate = () => {
    if (props.behavior !== 'visit') return props.run ?? props.whenAvailable;
    const navigate = props.navigate;
    const href = props.href;
    return navigate && (() => navigate(href));
  };
  const topic = () =>
    props.topic === undefined ? undefined : topics[props.topic];
  const plan = () =>
    entryPolicy(
      props.behavior !== 'visit' && !activate() ? 'read' : props.behavior,
      topic()?.[1] ?? props.subject ?? 'general',
      props.consequence
    );
  return (
    <MenuRow
      title={props.title}
      caption={props.description}
      captionUpdates={props.valueKind === 'progress'}
      titleLines={titleLines(props)}
      leading={
        props.topic === undefined ? (
          props.identity
        ) : (
          <Show keyed when={topic()}>
            {([Icon, , tone]) => (
              <Icon
                size={props.topic === 'checkConnection' ? 'sm' : 'md'}
                tone={tone}
              />
            )}
          </Show>
        )
      }
      iconTone={plan().iconTone}
      value={props.value}
      valueLines={valueLines(props.valueKind)}
      valueArrives={props.valueKind === 'pending'}
      tone={plan().tone}
      hideChevron={plan().hideChevron || props.secondaryAction !== undefined}
      expanded={props.expanded}
      selected={props.selected}
      current={props.current}
      href={props.href}
      onClick={activate()}
      disabled={props.disabled}
      trailing={props.control}
      accessory={props.secondaryAction}
      aria-label={props.name}
      dataSet={props.dataSet}
      pressDataSet={props.pressDataSet}
    />
  );
}
