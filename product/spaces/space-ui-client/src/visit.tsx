import { useShownChoice } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyRenderEffect,
} from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { ActivityRegion } from '@platform/ui-client/activity-region';
import {
  KeepAlivePane,
  useScreenActive,
  useStagedScreen,
} from '@platform/ui-client/screen-focus';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { useActivityNavigation } from '@platform/ui-semantic-client/semantic-page';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { SpaceShellClaimFrame, useClaimSpaceShell } from './private-ownership';
import {
  BoardViewActions,
  useBoardView,
  useLiveBoardControls,
} from './space-in-game-template/space-action-bar';
import {
  SpaceLauncher,
  type SpaceLauncherAction,
  type SpaceLauncherGame,
} from './space-launcher';
import { type SpaceScreenChrome, SpaceShell } from './space-shell';
import { SpaceStageTemplate } from './space-stage-template';
import type { SpaceViewerCan } from './space-types';

export type {
  SpaceLauncherAction as GameShortcut,
  SpaceLauncherGame as AvailableGame,
} from './space-launcher';
export type { SpacePersonCapability } from './space-person-actions';
export type { SpaceShellTestIds as SpaceReferences } from './space-shell';
export type { SpacePerson, SpaceUpdate, SpaceViewerCan } from './space-types';

export type SpacePresencePerson = {
  readonly id: string;
  readonly name: string;
  readonly you?: boolean | undefined;
  readonly host?: boolean | undefined;
  readonly active: boolean;
};

type Visit = Omit<SpaceScreenChrome, 'notice'> & { hostName: string };
type Room = { visit: Visit; notice: JSX.Element };

type VisitShellOverride = {
  readonly stage: 'scroll' | 'fixed';
  readonly nameAs: 'heading' | 'context';
  readonly title?: string | undefined;
  readonly component?: string | undefined;
};

type VisitShellHost = {
  readonly claim: (
    read: Accessor<VisitShellOverride | undefined>
  ) => () => void;
};

const VisitShellContext = createContext<VisitShellHost | null>(null);

function createVisitShellOverrides() {
  const [stack, setStack] = createSignal<
    readonly Accessor<VisitShellOverride | undefined>[]
  >([], { ownedWrite: true });
  const current = (): VisitShellOverride | undefined => {
    const entries = stack();
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i]?.();
      if (entry !== undefined) return entry;
    }
    return undefined;
  };
  const claim = (
    read: Accessor<VisitShellOverride | undefined>
  ): (() => void) => {
    setStack((prev) => [...prev, read]);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      setStack((prev) => prev.filter((entry) => entry !== read));
    };
  };
  return { current, host: { claim } satisfies VisitShellHost };
}

function visitShellDataSet(
  override: VisitShellOverride | undefined
): { component: string } | undefined {
  const component = override?.component;
  return component === undefined ? undefined : { component };
}

/**
 * Scope room navigation and participation to the current visit. While it is
 * not yet known whether the viewer is in the space (`arriving`), a wide
 * screen keeps the app's own bar instead of drawing the space's.
 */
export function SpaceVisit(
  props: Room & {
    children: JSX.Element;
    arriving?: boolean | undefined;
    peopleChange?: { text: string } | undefined;
  }
) {
  const mode = useLayoutMode();
  useActivityNavigation(() => props.arriving !== true);
  const overrides = createVisitShellOverrides();
  const active = overrides.current;
  return (
    <VisitShellContext value={overrides.host}>
      <SpaceShellClaimFrame
        bare={props.arriving === true && mode() === 'wide'}
        shell={(Content) => (
          <SpaceShell
            spaceName={props.visit.spaceName}
            title={active()?.title ?? props.visit.title}
            onBack={props.visit.onBack}
            backLabel={props.visit.backLabel}
            backDisabled={props.visit.backDisabled}
            onMembers={props.visit.onMembers}
            presentCount={props.visit.presentCount}
            peopleChange={props.peopleChange}
            inviting={props.visit.inviting}
            onActivity={props.visit.onActivity}
            activity={props.visit.activity}
            onSettings={props.visit.onSettings}
            onMinimize={props.visit.onMinimize}
            onLeave={props.visit.onLeave}
            onStop={props.visit.onStop}
            endActionPending={props.visit.endActionPending}
            notice={props.notice}
            testIds={props.visit.testIds}
            nameAs={active()?.nameAs ?? 'context'}
            stage={active()?.stage ?? 'fixed'}
            dataSet={visitShellDataSet(active())}
          >
            <Content />
          </SpaceShell>
        )}
      >
        {props.children}
      </SpaceShellClaimFrame>
    </VisitShellContext>
  );
}

/**
 * The part of a screen that is built once the part around it has painted, so
 * that opening a space or a game never holds one frame for all of it.
 */
export function AfterOpening(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opened = useStagedScreen();
  return <Show when={opened()}>{props.children}</Show>;
}

/**
 * Keep the space's home launcher mounted while a game is open so pressing
 * Back returns in one frame without rebuilding the shell or game tiles.
 */
export function SpaceHomeDeck(props: {
  readonly showingHome: Accessor<boolean>;
  readonly home: () => JSX.Element;
  readonly children: JSX.Element;
}): JSX.Element {
  const [homeMounted, setHomeMounted] = createSignal(
    untrack(() => props.showingHome())
  );
  createSteadyEffect(
    () => props.showingHome(),
    (atHome) => {
      if (atHome) setHomeMounted(true);
    }
  );
  return (
    <>
      <Show when={homeMounted()}>
        <KeepAlivePane
          active={props.showingHome}
          paneId="space-home"
          size="content"
        >
          {props.home()}
        </KeepAlivePane>
      </Show>
      {props.children}
    </>
  );
}

type Gathering = Room & {
  roleKnown: boolean;
  offer: JSX.Element;
  permissions: SpaceViewerCan;
  present: number;
  games: readonly SpaceLauncherGame[];
  quickActions: readonly SpaceLauncherAction[];
  prepare?: (key: string) => void;
  choose: (key: string) => void;
  opening?: string | undefined;
  open: (action: SpaceLauncherAction) => void;
  references: {
    waiting: string;
    shortcuts: string;
    loading: string;
  };
};

function GatherBody(props: Gathering): JSX.Element {
  const active = useScreenActive();
  const session = useSpaceSessionStatus();
  const { opening, openAfterShowing } = useShownChoice();
  const canChoose = () =>
    active() &&
    props.roleKnown &&
    props.permissions.chooseGame &&
    !session?.readOnly;

  const choose = (key: string) =>
    openAfterShowing(key, () =>
      untrack(() => {
        if (canChoose() && props.games.some((game) => game.key === key))
          props.choose(key);
      })
    );
  const open = (action: SpaceLauncherAction) =>
    openAfterShowing(action.key, () =>
      untrack(() => {
        if (!canChoose()) return;
        const current = props.quickActions.find(
          (item) => item.key === action.key
        );
        if (current) props.open(current);
      })
    );
  return (
    <Show
      when={props.roleKnown}
      fallback={
        <Loading scope="page" dataSet={{ testid: props.references.loading }} />
      }
    >
      {props.offer}
      <SpaceLauncher
        controlsPainted
        can={props.permissions}
        hostName={props.visit.hostName}
        present={props.present}
        games={props.games}
        quickActions={props.quickActions}
        onPrepare={(key) => (canChoose() ? props.prepare?.(key) : undefined)}
        onChoose={canChoose() ? choose : undefined}
        opening={opening() ?? props.opening}
        onAction={canChoose() ? open : undefined}
        testIds={{
          status: props.permissions.chooseGame
            ? undefined
            : props.references.waiting,
          quickActions: props.references.shortcuts,
        }}
      />
    </Show>
  );
}

function VisitGather(props: {
  readonly host: VisitShellHost;
  readonly gathering: Gathering;
}): JSX.Element {
  const screenActive = useScreenActive();
  createSteadyRenderEffect(
    () =>
      screenActive()
        ? {
            host: props.host,
            override: {
              stage: 'scroll' as const,
              nameAs: 'heading' as const,
              title: props.gathering.visit.spaceName,
              component: 'SpaceStageTemplate',
            } satisfies VisitShellOverride,
          }
        : undefined,
    (next) => {
      if (next === undefined) return;
      return next.host.claim(() => next.override);
    }
  );
  return <GatherBody {...props.gathering} />;
}

function StandaloneGather(props: Gathering): JSX.Element {
  useClaimSpaceShell();
  return (
    <SpaceStageTemplate
      spaceName={props.visit.spaceName}
      title={props.visit.spaceName}
      onBack={props.visit.onBack}
      backLabel={props.visit.backLabel}
      backDisabled={props.visit.backDisabled}
      onMembers={props.visit.onMembers}
      presentCount={props.visit.presentCount}
      inviting={props.visit.inviting}
      onActivity={props.visit.onActivity}
      activity={props.visit.activity}
      onSettings={props.visit.onSettings}
      onMinimize={props.visit.onMinimize}
      onLeave={props.visit.onLeave}
      onStop={props.visit.onStop}
      endActionPending={props.visit.endActionPending}
      onPersonAction={props.visit.onPersonAction}
      personCapabilities={props.visit.personCapabilities}
      notice={props.notice}
      testIds={props.visit.testIds}
    >
      <GatherBody {...props} />
    </SpaceStageTemplate>
  );
}

/** Connect the people and activities in this space to the shared space shell. */
export function Gather(props: Gathering): JSX.Element {
  const visitShell = useContext(VisitShellContext);
  return (
    <Show when={visitShell} fallback={<StandaloneGather {...props} />}>
      {(host) => <VisitGather host={host()} gathering={props} />}
    </Show>
  );
}

/** Explain why a visit ended and provide a way to leave the closed space. */
export function ClosedSpace(props: {
  name: string;
  leave: () => void;
  references: { back: string; name: string; stopped: string };
  children: JSX.Element;
}) {
  const { t } = useLingui();
  return (
    <SpaceShell
      spaceName={props.name}
      onBack={props.leave}
      backLabel={t`Back to Spaces`}
      nameAs="context"
      onRefresh={false}
      testIds={props.references}
      dataSet={{ testid: props.references.stopped, screen: 'space-stopped' }}
    >
      {props.children}
    </SpaceShell>
  );
}

/** Notify the space when the visitor interacts with its contents. */
export function VisitActivity(props: {
  active: () => void;
  children: JSX.Element;
}) {
  return (
    <ActivityRegion grow onActivity={props.active}>
      {props.children}
    </ActivityRegion>
  );
}
type Access =
  | { viewer: 'spectator' }
  | { viewer: 'player' | 'organizer'; reversible: boolean };
/** Apply the visitor's participation and control rights to the current session. */
export function Perspective(props: Access) {
  return (
    <BoardViewActions
      canFlip={props.viewer !== 'spectator' && props.reversible}
      focus={props.viewer !== 'organizer'}
    />
  );
}

type Side = 'white' | 'black' | 'red' | 'blue';
export function usePerspective(
  start: () => Side,
  reversible: () => boolean,
  live: () => boolean
) {
  const view = useBoardView();
  useLiveBoardControls(live);
  return (): Side => {
    if (!view?.flipped() || !reversible()) return start();
    return start() === 'white' ? 'black' : 'white';
  };
}
