import { awaitingSetups } from '@libs/game-matchmaking-shared-ts/game-state';
import { SHARED_MATCHMAKING_SCREEN } from '@libs/game-matchmaking-shared-ts/multiplayer-link';
import { multiplayerSides } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import {
  DEFAULT_TIME_CONTROL,
  timeControlOf,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { useGameLaunch } from '@libs/spaces-client-ts/game-setup-mode';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState, useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import type { Kv } from '@pkgs/kv-root-shared-ts/interface';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import type { MultiplayerFindChoice } from './matchmaking-home-view';
import type { MultiplayerConfirm } from './multiplayer-game-view';
import type { MultiplayerControlsModel } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';

export type MultiplayerStage =
  | 'loading'
  | 'unavailable'
  | 'denied'
  | 'idle'
  | 'searching'
  | 'setup'
  | 'playing'
  | 'finished';

export type MultiplayerStanding = {
  readonly denied: boolean;
  readonly loading: boolean;
  readonly game: {
    readonly ongoing: boolean;
    readonly awaitingSetups: boolean;
  } | null;
  readonly searching: boolean;
  readonly mayFind: boolean;
};

export function multiplayerStageOf(
  standing: MultiplayerStanding
): MultiplayerStage {
  if (standing.denied) return 'denied';
  if (standing.game?.ongoing === true)
    return standing.game.awaitingSetups ? 'setup' : 'playing';
  if (standing.searching) return 'searching';
  if (standing.game !== null) return 'finished';
  if (standing.loading) return 'loading';
  return standing.mayFind ? 'idle' : 'unavailable';
}

export function multiplayerPlaying(stage: MultiplayerStage): boolean {
  return (
    stage === 'searching' ||
    stage === 'setup' ||
    stage === 'playing' ||
    stage === 'finished'
  );
}

export function useMultiplayerStage(
  data: MultiplayerData,
  denied: Accessor<boolean>,
  pending: Accessor<boolean>
): Accessor<MultiplayerStage> {
  const rules = useTurnGames();
  return createMemo(() => {
    if (pending()) return 'loading';
    const game = data.game();
    return multiplayerStageOf({
      denied: denied(),
      loading: data.loading(),
      game:
        game === null
          ? null
          : {
              ongoing: game.outcome === 'ongoing',
              awaitingSetups:
                rules.forPosition(game.fen).setup !== undefined &&
                awaitingSetups(game),
            },
      searching: data.search()?.standing === 'waiting',
      mayFind: data.participant() || data.seeksForSpace(),
    });
  });
}

const TIME_CONTROLS_KEY = asKeyword('chess.multiplayer/chosen-time-control');

function isTimeControlMap(value: unknown): value is Record<string, string> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

const TIME_CONTROLS_CODEC = jsonKvCodec<Record<string, string>>(
  TIME_CONTROLS_KEY,
  isTimeControlMap
);

function validPlainClock(
  id: string | null | undefined,
  presets: readonly { id: string }[]
): string | null {
  const preset = presets.find((p) => id === p.id || id?.endsWith('/' + p.id));
  if (preset) return preset.id;
  if (!id || timeControlOf(id) === null) return null;
  return id.split('/').at(-1) ?? null;
}

const rememberedTimeControls = new WeakMap<Kv, Record<string, string>>();

export function useMultiplayerFind(data: MultiplayerData) {
  const rules = useTurnGames();
  const kv = useKvOptional();
  const [hydrated, setHydrated] = createSignal(kv === undefined);
  const [saved, setSaved] = createKvState<Record<string, string>>({
    key: TIME_CONTROLS_KEY,
    default: kv === undefined ? {} : (rememberedTimeControls.get(kv) ?? {}),
    codec: TIME_CONTROLS_CODEC,
    onHydrated: () => setHydrated(true),
  });
  createEffect(saved, (current) => {
    if (kv !== undefined) rememberedTimeControls.set(kv, current);
  });
  const adjustable = (): boolean => {
    const matched = rules.capability(data.gameId(), 'matchmaking');
    return matched?.clockChoices === true && matched.customIncrement === true;
  };
  const presets = () => {
    const match = rules.capability(data.gameId(), 'matchmaking');
    return match?.clockChoices ? (match.presets ?? []) : [];
  };
  const timeControl = (): string =>
    validPlainClock(saved()[data.gameId()], presets()) ??
    validPlainClock(data.current()?.time_control, presets()) ??
    DEFAULT_TIME_CONTROL;
  const choose = (next: string): void => {
    const plain = validPlainClock(next, presets());
    if (plain === null) return;
    setSaved((prev) => {
      const updated = { ...prev, [data.gameId()]: plain };
      if (kv !== undefined) rememberedTimeControls.set(kv, updated);
      return updated;
    });
  };
  const find = createMemo(
    (): MultiplayerFindChoice => ({
      presets: presets(),
      players: gameSides(rules.byId(data.gameId())).length,
      timed:
        rules.capability(data.gameId(), 'matchmaking')?.clockChoices === true,
      customIncrement: adjustable(),
      timeControl: timeControl(),
      fresh: data.current() === null && data.search() === null,
    })
  );
  return { find, choose, hydrated };
}

export function useMultiplayerConfirm(
  data: MultiplayerData,
  controls: MultiplayerControlsModel,
  leaveAction: Accessor<MultiplayerConfirm | null>
) {
  const [choice, setChoice] = createSignal<{
    id: string;
    kind: MultiplayerConfirm;
  } | null>(null);
  const confirming = () => {
    const selected = choice();
    if (!selected || selected.id !== data.game()?.id) return null;
    const offered = leaveAction();
    return offered === null || offered === selected.kind ? selected.kind : null;
  };
  return {
    confirming,
    open: (kind: MultiplayerConfirm): void => {
      const game = data.game();
      if (!game) return;
      setChoice({ id: game.id, kind });
    },
    close: (): void => {
      setChoice(null);
    },
    manyPlayers: (): boolean => {
      const game = data.game();
      return game !== null && multiplayerSides(game).length > 2;
    },
    run: async () => {
      const kind = confirming();
      const id = data.rawGame()?.id;
      if (!kind || !id || id !== choice()?.id) return;
      if (kind === 'abort') await controls.abort();
      else await controls.resign();
    },
  };
}

type MenuSearchStep = 'skip' | 'wait' | 'find';

function menuSearchHeld(facts: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly checking: boolean;
  readonly online: boolean;
}): boolean {
  return !facts.requested || facts.readOnly || facts.checking || !facts.online;
}

function menuSearchStep(facts: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly checking: boolean;
  readonly online: boolean;
  readonly stage: MultiplayerStage;
  readonly seeks: boolean;
  readonly returnInstead: boolean;
  readonly loading: boolean;
  readonly hydrated: boolean;
}): MenuSearchStep {
  if (menuSearchHeld(facts)) return 'skip';
  if (facts.stage === 'loading') return 'wait';
  if (facts.stage !== 'idle' || !facts.seeks || facts.returnInstead)
    return 'skip';
  return facts.loading || !facts.hydrated ? 'wait' : 'find';
}

export function useMenuSearch(
  props: { data: MultiplayerData; controls: MultiplayerControlsModel },
  screen: {
    stage: Accessor<MultiplayerStage>;
    finding: ReturnType<typeof useMultiplayerFind>;
  }
) {
  const device = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const [requested, setRequested] = createSignal(
    useGameLaunch(SHARED_MATCHMAKING_SCREEN) === 'play'
  );
  createEffect(
    () =>
      menuSearchStep({
        requested: requested(),
        readOnly: device?.readOnly === true,
        checking: device?.checking === true,
        online: sync.status().online,
        stage: screen.stage(),
        seeks: props.data.seeksForSpace(),
        returnInstead: props.controls.returnInstead() !== null,
        loading: props.controls.loading(),
        hydrated: screen.finding.hydrated(),
      }),
    (action) => {
      if (action === 'wait' || !untrack(requested)) return;
      setRequested(false);
      if (action !== 'find') return;
      const choice = untrack(screen.finding.find);
      void untrack(() =>
        props.controls.begin(choice.timed ? choice.timeControl : undefined)
      ).catch(() => undefined);
    }
  );
  return requested;
}
