import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  CheckIcon,
  CrownIcon,
  EllipsisIcon,
  EyeIcon,
  LayoutGridIcon,
  MicOffIcon,
  MoonIcon,
  PlayIcon,
  SlidersHorizontalIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { StatusDot } from '@pkgs/ui-root-client-ts/status-dot';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { For, Match, Show, Switch } from 'solid-js';
import launcherStyles from '../space-launcher/space-launcher.module.css';
import type { SpacePersonStatus } from '../space-types';
import styles from './space-people-row.module.css';

const GLYPH = 'xs';

function statusTone(status: SpacePersonStatus): string {
  if (status === 'choosing' || status === 'settingUp') return 'busy';
  if (status === 'ready') return 'ready';
  if (status === 'turn') return 'turn';
  return 'quiet';
}

function StatusGlyph(props: { status: SpacePersonStatus }): JSX.Element {
  return (
    <Switch>
      <Match when={props.status === 'choosing'}>
        <LayoutGridIcon size={GLYPH} tone="inherit" bold />
      </Match>
      <Match when={props.status === 'watching'}>
        <EyeIcon size={GLYPH} tone="inherit" bold />
      </Match>
      <Match when={props.status === 'settingUp'}>
        <SlidersHorizontalIcon size={GLYPH} tone="inherit" bold />
      </Match>
      <Match when={props.status === 'notReady'}>
        <EllipsisIcon size={GLYPH} tone="inherit" bold />
      </Match>
      <Match when={props.status === 'ready'}>
        <CheckIcon size={GLYPH} tone="inherit" bold />
      </Match>
      <Match when={props.status === 'turn'}>
        <PlayIcon size={GLYPH} tone="inherit" bold />
      </Match>
      <Match when={props.status === 'away'}>
        <MoonIcon size={GLYPH} tone="inherit" bold />
      </Match>
    </Switch>
  );
}

/**
 * The marks over a space avatar: the host's crown at the top end, the
 * status at the bottom end, the muted microphone at the bottom start. Each
 * is its own shape; the cell's accessible name says them in words.
 */
export function SpacePersonBadges(props: {
  host: boolean;
  status: SpacePersonStatus | undefined;
  muted: boolean;
}): JSX.Element {
  return (
    <>
      <Show when={props.host}>
        <span class={styles['badge']} data-slot="role" data-badge="host">
          <CrownIcon size={GLYPH} tone="inherit" bold />
        </span>
      </Show>
      <Show when={props.status}>
        {(status) => (
          <span
            class={styles['badge']}
            data-slot="status"
            data-badge={status()}
            data-tone={statusTone(status())}
          >
            <StatusGlyph status={status()} />
          </span>
        )}
      </Show>
      <Show when={props.muted}>
        <span class={styles['badge']} data-slot="mute" data-badge="muted">
          <MicOffIcon size={GLYPH} tone="inherit" bold />
        </span>
      </Show>
    </>
  );
}

export type SpaceLauncherPerson = {
  readonly id: string;
  readonly name: string;
  readonly you?: boolean | undefined;
  readonly host?: boolean | undefined;
  readonly active: boolean;
};

const MAX_VISIBLE_PEOPLE = 6;

function SpaceLauncherPresenceChips(props: {
  readonly people: readonly SpaceLauncherPerson[];
}): JSX.Element {
  const { t } = useLingui();
  const visible = () => props.people.slice(0, MAX_VISIBLE_PEOPLE);
  const extra = () => Math.max(0, props.people.length - MAX_VISIBLE_PEOPLE);
  const labelOf = (person: SpaceLauncherPerson): string => {
    if (person.you === true) return t`You`;
    const trimmed = person.name.trim();
    return trimmed === '' ? t`Guest` : trimmed;
  };
  return (
    <>
      <For each={visible()}>
        {(person) => (
          <span
            class={launcherStyles['personChip']}
            data-member={person.id}
            data-activity={person.active ? 'active' : 'idle'}
          >
            <StatusDot
              status={person.active ? 'online' : 'warning'}
              size="sm"
            />
            <span class={`text textLabel ${launcherStyles['personName']}`}>
              {labelOf(person)}
            </span>
            <span class={`text textCaption ${launcherStyles['personState']}`}>
              {person.active ? t`Active` : t`Idle`}
            </span>
          </span>
        )}
      </For>
      <Show when={extra() > 0}>
        {(() => {
          const count = extra();
          return (
            <span
              class={`text textCaption ${launcherStyles['personOverflow']}`}
            >
              {t`+${count} more`}
            </span>
          );
        })()}
      </Show>
    </>
  );
}

export function SpaceLauncherPresenceSection(props: {
  readonly people: readonly SpaceLauncherPerson[];
  readonly onMembers?: (() => void) | undefined;
  readonly testId?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const cue = useUiCue();
  return (
    <section
      class={launcherStyles['presenceSection']}
      aria-label={t`In this space`}
      data-testid={props.testId}
    >
      <Show
        when={props.onMembers}
        keyed
        fallback={
          <div class={launcherStyles['presenceList']}>
            <SpaceLauncherPresenceChips people={props.people} />
          </div>
        }
      >
        {(openMembers) => (
          <SdkButton
            type="button"
            class={launcherStyles['presenceButton']}
            onClick={() => {
              cue('press-secondary');
              openMembers();
            }}
          >
            <VisuallyHidden>{`${t`In this space`}: `}</VisuallyHidden>
            <SpaceLauncherPresenceChips people={props.people} />
          </SdkButton>
        )}
      </Show>
    </section>
  );
}
