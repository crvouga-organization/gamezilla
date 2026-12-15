import { GameTile, gameMotif } from '@pkgs/game-ui-client-ts/game-tile';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { ChevronRightIcon } from '@pkgs/ui-root-client-ts/icons';
import { useStageReady } from '@pkgs/ui-root-client-ts/screen-slot';
import { Spinner } from '@pkgs/ui-root-client-ts/spinner';
import { SwapText } from '@pkgs/ui-root-client-ts/text';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { For, Match, Show, Switch } from 'solid-js';
import { spaceGameFit } from '../space-game-fit';

import type { SpaceGame, SpaceViewerCan } from '../space-types';
import styles from './space-launcher.module.css';

export type SpaceLauncherAction = {
  readonly key: string;
  readonly gameKey: string;
  readonly screen: string;
  readonly title: string;
  readonly caption?: string | undefined;
  readonly testId?: string | undefined;
};

export type SpaceLauncherProps = {
  /** The host already painted its navigation before mounting the launcher. */
  controlsPainted?: boolean;
  /** Who may choose picks; everyone else suggests or watches. */
  can: SpaceViewerCan;
  /** The host's name, in a guest's status line and the host's tile. */
  hostName: string;
  /** How many people are in the space, for each game's fit. */
  present: number;
  /** Every game, one tile each, in the order given. */
  games: readonly SpaceLauncherGame[];
  /** A guest sees the tile the host is on (its `key`). */
  lookingAt?: string | undefined;
  /** The host picked a game: open its setup. */
  onChoose?: ((key: string) => void) | undefined;
  /** Recommended one-click shortcuts into game modes, shown to the host. */
  quickActions?: readonly SpaceLauncherAction[] | undefined;
  /** The host picked a quick action: jump straight to that game screen. */
  onAction?: ((action: SpaceLauncherAction) => void) | undefined;
  /**
   * A guest suggested a game to the host. Unset where guests cannot
   * suggest: their tiles only show, and no line offers it.
   */
  onSuggest?: ((key: string) => void) | undefined;
  /** `data-testid`s for harness bindings. */
  testIds?:
    | {
        status?: string | undefined;
        quickActions?: string | undefined;
      }
    | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function useCopy(props: SpaceLauncherProps) {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const host = () => props.can.chooseGame;
  const suggests = () => props.onSuggest !== undefined;
  const choosing = () =>
    props.hostName === ''
      ? t`The host is choosing a game`
      : t`${props.hostName} is choosing a game`;
  const guestHint = () =>
    suggests()
      ? t`Tap a game to suggest it, or watch when play starts.`
      : t`You can watch or join when there’s a seat.`;
  const guestFoot = () =>
    suggests()
      ? t`Only the host starts a game. Dimmed games don't fit ${props.present} players.`
      : t`Only the host starts a game.`;
  return {
    status: () => {
      if (session?.paused) return t`Waiting to reconnect`;
      if (session?.following && host()) return t`Watching game selection`;
      return host() ? t`Pick a game` : choosing();
    },
    hint: () => {
      if (session?.paused)
        return t`Game choices will update when the space reconnects.`;
      if (session?.following)
        return t`The game will appear here when it starts.`;
      return host()
        ? t`Play solo, with bots or with friends. Others can watch.`
        : guestHint();
    },
    showActions: host,
    section: () => (host() || !suggests() ? t`Games` : t`Suggest a game`),
    quickActions: () => t`Quick actions`,
    foot: () => (host() ? '' : guestFoot()),
  };
}

/** The catalogue stays in its supplied order as people join and leave.
 * Seating belongs to game setup. Only guest suggestions depend on fit. */
export function SpaceLauncher(props: SpaceLauncherProps): JSX.Element {
  const copy = useCopy(props);
  const artwork = useStageReady('after-controls');
  const Actions = () => (
    <Show when={copy.showActions()}>
      <SpaceLauncherActionSection
        artwork={artwork()}
        title={copy.quickActions()}
        actions={props.quickActions ?? []}
        onAction={props.onAction}
        testId={props.testIds?.quickActions}
      />
    </Show>
  );
  const mode = useLayoutMode();
  return (
    <div
      class={styles['stage']}
      data-layout={mode()}
      {...dataAttrs({ component: 'SpaceLauncher', ...props.dataSet })}
    >
      <section class={styles['status']}>
        <h2 class="text textTitle" data-testid={props.testIds?.status}>
          <SwapText>{copy.status()}</SwapText>
        </h2>
        <p class={`text textBody ${styles['muted']} ${styles['hint']}`}>
          <Show when={!props.can.chooseGame}>
            <Spinner size="sm" decorative />
          </Show>
          <SwapText>{copy.hint()}</SwapText>
        </p>
      </section>
      <Actions />
      <Show when={props.controlsPainted === true || artwork()}>
        <SpaceLauncherGamesSection
          launcher={props}
          label={copy.section()}
          foot={copy.foot()}
        />
      </Show>
    </div>
  );
}

function ActionCard(props: {
  readonly artwork: boolean;
  readonly action: SpaceLauncherAction;
  readonly onAction?: ((action: SpaceLauncherAction) => void) | undefined;
}): JSX.Element {
  const cue = useUiCue();
  return (
    <SdkButton
      type="button"
      class={styles['actionCard']}
      data-testid={props.action.testId}
      aria-disabled={props.onAction === undefined ? 'true' : undefined}
      onClick={() => {
        if (props.onAction === undefined) return;
        cue('press');
        props.onAction(props.action);
      }}
    >
      <span class={styles['actionArt']}>
        <Show when={props.artwork}>
          <GameTile motif={gameMotif(props.action.gameKey)} size="cover" />
        </Show>
      </span>
      <span class={styles['actionWords']}>
        <span class={`text textBodyBold ${styles['actionTitle']}`}>
          {props.action.title}
        </span>
        <Show when={props.action.caption}>
          {(caption) => (
            <span class={`text textCaption ${styles['actionCaption']}`}>
              {caption()}
            </span>
          )}
        </Show>
      </span>
      <span class={styles['actionChevron']} aria-hidden="true">
        <ChevronRightIcon size="md" />
      </span>
    </SdkButton>
  );
}

function SpaceLauncherActionSection(props: {
  readonly artwork: boolean;
  readonly title: string;
  readonly actions: readonly SpaceLauncherAction[];
  readonly onAction?: ((action: SpaceLauncherAction) => void) | undefined;
  readonly testId?: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.actions.length > 0}>
      <section
        class={styles['actionsSection']}
        aria-label={props.title}
        data-testid={props.testId}
      >
        <h3 class={`text textHeading ${styles['actionsHeader']}`}>
          {props.title}
        </h3>
        <div class={styles['actionsGrid']}>
          <For each={props.actions}>
            {(action) => (
              <ActionCard
                action={action}
                artwork={props.artwork}
                onAction={props.onAction}
              />
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

function SpaceLauncherGamesSection(props: {
  readonly launcher: SpaceLauncherProps;
  readonly label: string;
  readonly foot: string;
}): JSX.Element {
  const press = (key: string): (() => void) | undefined => {
    const pressed = props.launcher.can.chooseGame
      ? props.launcher.onChoose
      : props.launcher.onSuggest;
    return pressed === undefined ? undefined : () => pressed(key);
  };
  const artwork = useStageReady('after-controls');
  return (
    <section class={styles['games']} aria-label={props.label}>
      <div class={styles['grid']}>
        <For each={props.launcher.games}>
          {(game) => (
            <SpaceLauncherTile
              game={game}
              artwork={artwork()}
              can={props.launcher.can}
              present={props.launcher.present}
              hostName={props.launcher.hostName}
              looking={
                !props.launcher.can.chooseGame &&
                props.launcher.lookingAt === game.key
              }
              onPress={press(game.key)}
            />
          )}
        </For>
      </div>
      <Show when={props.launcher.games.length > 0 && props.foot !== ''}>
        <p class={`text textCaption ${styles['foot']}`}>
          <SwapText>{props.foot}</SwapText>
        </p>
      </Show>
    </section>
  );
}

export type SpaceLauncherGame = Pick<SpaceGame, 'key' | 'name' | 'players'> & {
  suggestedBy?: { name: string; you?: boolean | undefined } | undefined;
  testId?: string | undefined;
};

function usePlayerCounts() {
  const { t } = useLingui();
  const counts = (values: readonly number[]): string => {
    const first = values[0] ?? 1;
    const last = values.at(-1) ?? first;
    if (values.length === 1) {
      return first === 1 ? t`Solo` : t`${first} players`;
    }
    if (last - first === values.length - 1) return t`${first}–${last} players`;
    if (values.length === 2) return t`${first} or ${last}`;
    return t`${values.join(', ')} players`;
  };
  return counts;
}

function TileMark(props: {
  game: SpaceLauncherGame;
  needs: number | undefined;
  looking: boolean;
  hostName: string;
}): JSX.Element {
  const { t } = useLingui();
  const counts = usePlayerCounts();
  return (
    <Switch
      fallback={
        <span class={`text textCaption ${styles['fit']}`}>
          {props.needs !== undefined
            ? t`Needs ${props.needs}`
            : counts(props.game.players.counts)}
        </span>
      }
    >
      <Match when={props.looking}>
        <span class={`text textLabel ${styles['looking']}`}>
          {t`${props.hostName} is looking`}
        </span>
      </Match>
      <Match when={props.game.suggestedBy}>
        {(by) => (
          <Badge
            size="sm"
            intent="brand"
            tone="subtle"
            label={
              by().you === true ? t`You suggested` : t`${by().name} suggested`
            }
          />
        )}
      </Match>
    </Switch>
  );
}

function useCuedPress(press: () => (() => void) | undefined): () => void {
  const cue = useUiCue();
  return () => {
    const run = press();
    if (run === undefined) return;
    cue('press');
    run();
  };
}

/** A game's capacity describes its modes, never the current audience. */
export function SpaceLauncherTile(props: {
  artwork?: boolean;
  game: SpaceLauncherGame;
  can: SpaceViewerCan;
  present: number;
  hostName: string;
  /** The host is on this tile (shown to a guest). */
  looking: boolean;
  /** Pressing does something for this viewer: unset, the tile only shows. */
  onPress: (() => void) | undefined;
}): JSX.Element {
  const needs = () => {
    if (props.can.chooseGame || props.onPress === undefined) return undefined;
    const fit = spaceGameFit(props.game.players, props.present);
    return fit.kind === 'needs' ? fit.target : undefined;
  };
  const pressed = () =>
    props.game.suggestedBy?.you === true ? 'true' : 'false';
  const press = () => {
    if (needs() !== undefined) return undefined;
    return props.onPress;
  };
  const onClick = useCuedPress(press);
  return (
    <SdkButton
      type="button"
      class={styles['tile']}
      data-game={props.game.key}
      data-testid={props.game.testId}
      data-dimmed={String(needs() !== undefined)}
      data-looking={String(props.looking)}
      aria-disabled={press() === undefined ? 'true' : undefined}
      aria-pressed={props.can.chooseGame ? undefined : pressed()}
      onClick={onClick}
    >
      <span class={styles['art']}>
        <Show when={props.artwork !== false}>
          <GameTile motif={gameMotif(props.game.key)} size="cover" />
        </Show>
      </span>
      <span class={styles['words']}>
        <span class={`text textBodyBold ${styles['name']}`}>
          {props.game.name}
        </span>
        <span class={styles['mark']}>
          <TileMark
            game={props.game}
            needs={needs()}
            looking={props.looking}
            hostName={props.hostName}
          />
        </span>
      </span>
    </SdkButton>
  );
}
