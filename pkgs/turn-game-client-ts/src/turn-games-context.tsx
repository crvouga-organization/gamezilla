import type {
  GameAmbienceTheme,
  GameCue,
} from '@pkgs/turn-game-shared-ts/game-cue';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  useContext,
} from 'solid-js';

type TurnGamesContextValue = {
  readonly rules: TurnGames;
  readonly presentations: readonly GamePresentation<JSX.Element>[];
};

const Context = createContext<Accessor<TurnGamesContextValue>>();
export function TurnGamesProvider(props: {
  rules: TurnGames;
  presentations: readonly GamePresentation<JSX.Element>[];
  children: JSX.Element;
}): JSX.Element {
  const value = createMemo(() => ({
    rules: props.rules,
    presentations: props.presentations,
  }));
  return <Context value={value}>{props.children}</Context>;
}
export function useTurnRules(): Accessor<TurnGames> {
  const read = useContext(Context);
  return createMemo(() => read().rules);
}

export function useTurnGames(): TurnGames {
  const read = useContext(Context);
  return {
    get games() {
      return read().rules.games;
    },
    turnsForPosition: (position) => read().rules.turnsForPosition(position),
    simulation: (id) => read().rules.simulation(id),
    offers: (id, capability) => read().rules.offers(id, capability),
    capability: (id, capability) => read().rules.capability(id, capability),
    byId: (id) => read().rules.byId(id),
    forPosition: (position) => read().rules.forPosition(position),
    forControl: (control) => read().rules.forControl(control),
  };
}
export function useGamePresentation() {
  const read = useContext(Context);
  return (position: string): GamePresentation<JSX.Element> => {
    const value = read();
    const id = value.rules.forPosition(position).id;
    const presentation = value.presentations.find((p) => p.id === id);
    if (presentation === undefined)
      throw new Error(`Missing game presentation: ${id}`);
    return presentation;
  };
}

export function useGameGoal() {
  const read = useContext(Context);
  return (gameId: string): string | undefined =>
    read()
      .presentations.find((p) => p.id === gameId)
      ?.goal?.();
}

export type GameCuePort = {
  readonly play: (cue: GameCue) => void;
  readonly feel?: (cue: GameCue) => void;
  readonly ambience?: (theme: GameAmbienceTheme) => () => void;
};

const SILENT: GameCuePort = { play: () => undefined, feel: () => undefined };

const CuePortContext = createContext<Accessor<GameCuePort>>(() => SILENT);

/** Provides the active game audio and haptic cue port to descendants. */
export function GameCuePortProvider(props: {
  readonly port: GameCuePort;
  readonly children: JSX.Element;
}): JSX.Element {
  const port = createMemo(() => props.port);
  return <CuePortContext value={port}>{props.children}</CuePortContext>;
}

export function useGameCuePort(): GameCuePort {
  const read = useContext(CuePortContext);
  return {
    play: (cue) => read().play(cue),
    feel: (cue) => read().feel?.(cue),
    ambience: (theme) => read().ambience?.(theme) ?? (() => undefined),
  };
}

export function useGameAmbience(
  theme: Accessor<GameAmbienceTheme | null>
): void {
  const port = useGameCuePort();
  createEffect(theme, (active) => {
    if (active === null || port.ambience === undefined) return undefined;
    return port.ambience(active);
  });
}
