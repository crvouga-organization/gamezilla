import type { PlayMode } from '@libs/game-session-shared-ts/game-session-state';
import { useGameLaunch } from '@libs/spaces-client-ts/game-setup-mode';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';
import type { GameSessionScreenModel } from './use-game-session-screen';

type MenuStartModel = Omit<
  Pick<
    GameSessionScreenModel,
    | 'current'
    | 'elsewhere'
    | 'canCreate'
    | 'quickStart'
    | 'connected'
    | 'entry'
    | 'startBots'
    | 'challenge'
    | 'openTable'
  >,
  'current' | 'elsewhere' | 'entry'
> & {
  readonly current: Accessor<ReturnType<GameSessionScreenModel['current']>>;
  readonly elsewhere: Accessor<ReturnType<GameSessionScreenModel['elsewhere']>>;
  readonly entry: Accessor<ReturnType<GameSessionScreenModel['entry']>>;
};

function canStartMenuSession(args: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly model: MenuStartModel;
}): boolean {
  const { requested, readOnly, model } = args;
  if (!requested || readOnly) return false;
  return model.current() === null && model.elsewhere() === null;
}

function resolveHumanStartAction(
  model: MenuStartModel,
  online: boolean,
  launch: ReturnType<typeof useGameLaunch>
): 'wait' | 'skip' | 'start' {
  if (!online) return 'skip';
  if (!model.connected()) return 'wait';
  const launchAllowed = launch !== 'local' || model.entry().local;
  return model.canCreate() && launchAllowed ? 'start' : 'skip';
}

function resolveMenuStartAction(args: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly online: boolean;
  readonly model: MenuStartModel;
  readonly mode: PlayMode;
  readonly launch: ReturnType<typeof useGameLaunch>;
}): 'wait' | 'skip' | 'start' {
  const { requested, readOnly, online, model, mode, launch } = args;
  if (!canStartMenuSession({ requested, readOnly, model })) return 'skip';
  if (mode === 'vs-bot')
    return model.quickStart() && model.canCreate() ? 'start' : 'skip';
  return resolveHumanStartAction(model, online, launch);
}

function runMenuStartOperation(
  model: MenuStartModel,
  mode: PlayMode,
  launch: ReturnType<typeof useGameLaunch>
): Promise<unknown> {
  if (mode === 'vs-bot') return model.startBots();
  if (launch === 'local') {
    return model.challenge(undefined, {
      local: true,
      minutes: 0,
      increment: 0,
    });
  }
  return model.openTable();
}

export function useMenuStart(props: {
  readonly model: MenuStartModel;
  readonly mode: PlayMode;
}) {
  const model = props.model;
  const device = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const mode = untrack(() => props.mode);
  const launch = useGameLaunch(mode);
  let requested = launch !== undefined;
  const [opening, setOpening] = createSignal(requested);
  createEffect(
    () =>
      requested && device?.checking === true && sync.status().online
        ? 'wait'
        : resolveMenuStartAction({
            requested,
            readOnly: device?.readOnly === true,
            online: sync.status().online,
            model,
            mode,
            launch,
          }),
    (action) => {
      if (action === 'wait' || !requested) return;
      requested = false;
      if (action !== 'start') {
        setOpening(false);
        return;
      }
      const operation = untrack(() =>
        runMenuStartOperation(model, mode, launch)
      );
      void operation.catch(() => undefined).finally(() => setOpening(false));
    }
  );
  return opening;
}
