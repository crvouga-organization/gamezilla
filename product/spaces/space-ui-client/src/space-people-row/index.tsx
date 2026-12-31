import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Avatar, avatarInitials } from '@platform/ui-client/avatar';
import { SdkButton } from '@platform/ui-client/button-parts';
import {
  CheckIcon,
  CrownIcon,
  EllipsisIcon,
  EyeIcon,
  LayoutGridIcon,
  MicOffIcon,
  MoonIcon,
  PlayIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from '@platform/ui-client/icons';
import { useUiCue } from '@platform/ui-client/theme-context';
import { DinosaurFace } from '@platform/ui-semantic-client/semantic-portrait';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { GameSeatSwatch } from '@product/game-ui-client/game-seat-swatch';
import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import type {
  SpaceGameSeat,
  SpacePerson,
  SpacePersonData,
  SpacePersonStatus,
  SpacePersonWords,
  SpacePhase,
} from '../space-types';
import { spaceDataSet, useSpacePersonWords } from '../space-types';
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

function SpacePersonBadges(props: {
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

type SpacePersonCellProps = {
  person: SpacePerson;
  phase: SpacePhase;
  /** The data line: a game's setup data out of game. */
  data?: SpacePersonData | undefined;
  /** In game: the player's color, turn and data line (wins over `data`). */
  seat?: SpaceGameSeat | undefined;
  /** This person's menu is open. */
  expanded?: boolean | undefined;
  /** Pressed; `avatar` is what the entry's menu opens against. */
  onPress: (avatar: HTMLElement) => void;
  dataSet?: ComponentDataSet | undefined;
};

function CellAvatar(props: {
  person: SpacePerson;
  phase: SpacePhase;
  seat: SpaceGameSeat | undefined;
}): JSX.Element {
  const kind = () => {
    const held = props.person.kind;
    if (held === 'openSeat') return 'emptySeat';
    return held === 'remote' ? 'person' : held;
  };
  return (
    <Avatar
      kind={kind()}
      size="lg"
      you={props.person.you}
      initials={
        props.person.kind === 'person'
          ? avatarInitials(props.person.name) || undefined
          : undefined
      }
      tintKey={props.person.kind === 'person' ? props.person.id : undefined}
      uri={props.person.uri}
      svg={props.person.svg}
      artwork={
        props.person.dinosaur ? (
          <DinosaurFace look={props.person.dinosaur} />
        ) : undefined
      }
      seatColor={props.phase === 'inGame' ? props.seat?.color : undefined}
      accentRing={props.phase !== 'inGame' && props.person.host === true}
    />
  );
}

function DataLine(props: {
  data: SpacePersonData | undefined;
  on: boolean;
}): JSX.Element {
  return (
    <span
      class={`text textLabel ${styles['data']}`}
      data-on={String(props.on)}
      aria-hidden="true"
    >
      <Show when={props.data?.swatch}>
        {(look) => (
          <span class={styles['swatch']}>
            <GameSeatSwatch look={look()} />
          </span>
        )}
      </Show>
      <Show when={props.data?.value}>{(value) => <span>{value()}</span>}</Show>
    </span>
  );
}

function cellText(
  person: SpacePerson,
  words: SpacePersonWords,
  data: SpacePersonData | undefined
): string {
  const initials =
    person.kind === 'person' ? avatarInitials(person.name) : undefined;
  return [initials, words.name(person), data?.swatch?.mark, data?.value]
    .filter(Boolean)
    .join(' ');
}

function SpacePersonCell(props: SpacePersonCellProps): JSX.Element {
  const words = useSpacePersonWords();
  const turn = () => props.phase === 'inGame' && props.seat?.turn === true;
  const status = () => (turn() ? 'turn' : props.person.status);
  const data = () => (props.phase === 'inGame' ? props.seat?.data : props.data);
  const said = () =>
    [
      cellText(props.person, words, data()),
      ...words.summary(props.person, status(), data()),
    ].join(', ');
  let face: HTMLElement | undefined;
  return (
    <SdkButton
      type="button"
      class={styles['cell']}
      aria-label={said()}
      title={said()}
      aria-haspopup="menu"
      aria-expanded={props.expanded === true ? 'true' : 'false'}
      onClick={(event) => props.onPress(face ?? event.currentTarget)}
      data-person={props.person.id}
      data-kind={props.person.kind}
      data-host={props.person.host === true ? 'true' : undefined}
      data-status={status()}
      {...dataAttrs(
        spaceDataSet(
          { component: 'SpacePersonCell', ...props.dataSet },
          props.person.testId
        )
      )}
    >
      <span
        class={styles['face']}
        ref={(el) => {
          face = el;
        }}
      >
        <CellAvatar
          person={props.person}
          phase={props.phase}
          seat={props.seat}
        />
        <SpacePersonBadges
          host={props.person.host === true}
          status={status()}
          muted={props.person.muted === true}
        />
      </span>{' '}
      <span
        class={`text textCaption ${styles['name']}`}
        data-quiet={String(props.person.kind === 'openSeat')}
        aria-hidden="true"
      >
        {words.name(props.person)}
      </span>{' '}
      <DataLine data={data()} on={turn()} />
    </SdkButton>
  );
}

function InviteCell(props: { onInvite: () => void }): JSX.Element {
  const { t } = useLingui();
  const cue = useUiCue();
  return (
    <SdkButton
      type="button"
      class={styles['cell']}
      aria-label={t`Invite`}
      onClick={() => {
        cue('press-secondary');
        props.onInvite();
      }}
      {...dataAttrs({ component: 'SpaceInviteCell' })}
    >
      <span class={styles['face']}>
        <span class="box" aria-hidden="true">
          <Avatar kind="emptySeat" size="lg" />
        </span>
        <span class={styles['plus']} aria-hidden="true">
          <PlusIcon size="lg" tone="secondary" />
        </span>
      </span>
      <span class={`text textCaption ${styles['name']}`} data-quiet="true">
        <Trans>Invite</Trans>
      </span>
      <span class={`text textLabel ${styles['data']}`} />
    </SdkButton>
  );
}

export type SpacePeopleRowProps = {
  people: readonly SpacePerson[];
  phase: SpacePhase;
  /** Each person's data line out of game (`SpaceGameSetup.personData`). */
  data?: ((person: SpacePerson) => SpacePersonData | undefined) | undefined;
  /** Each person's seat in game (`SpaceGamePlay.seat`). */
  seat?: ((person: SpacePerson) => SpaceGameSeat | undefined) | undefined;
  /** The entry whose menu is open. */
  openId?: string | undefined;
  /** An entry was pressed; `avatar` is what its menu opens against. */
  onPerson: (id: string, avatar: HTMLElement) => void;
  /** Shows the Invite cell at the end; never while a game runs. */
  onInvite?: (() => void) | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `SpacePeopleRow` -- row 2 of a space: one `SpacePersonCell` per person,
 * bot and open seat, then Invite (hidden in game). One fixed height on
 * every screen; when more people are present than fit it scrolls sideways
 * and never wraps. The only place a person's identity and status appear.
 */
export function SpacePeopleRow(props: SpacePeopleRowProps): JSX.Element {
  const { t } = useLingui();
  return (
    <section
      class={styles['row']}
      aria-label={t`People in this space`}
      {...dataAttrs({ component: 'SpacePeopleRow', ...props.dataSet })}
    >
      <For each={props.people}>
        {(person) => (
          <SpacePersonCell
            person={person}
            phase={props.phase}
            data={props.data?.(person)}
            seat={props.seat?.(person)}
            expanded={props.openId === person.id}
            onPress={(avatar) => props.onPerson(person.id, avatar)}
          />
        )}
      </For>
      <Show when={props.phase !== 'inGame' ? props.onInvite : undefined}>
        {(onInvite) => <InviteCell onInvite={onInvite()} />}
      </Show>
    </section>
  );
}
