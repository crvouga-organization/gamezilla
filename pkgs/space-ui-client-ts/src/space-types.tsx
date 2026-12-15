import type { GameOptionFieldProps } from '@pkgs/game-ui-client-ts/game-option-field';
import type { GameSeatLook } from '@pkgs/game-ui-client-ts/game-seat-swatch';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { AvatarSeatColor } from '@pkgs/ui-root-client-ts/avatar';
import type { JSX } from '@solidjs/web';

export type SpaceViewerCan = {
  readonly chooseGame: boolean;
  readonly setUpGame: boolean;
  readonly managePeople: boolean;
};

import type { SpaceEvent } from '@pkgs/ui-records-client-ts/history';

export type SpaceUpdate = {
  readonly id: string;
  readonly text: string;
  readonly event: SpaceEvent;
};

export type SpacePhase = 'choosing' | 'settingUp' | 'inGame';

export type SpacePersonStatus =
  | 'choosing'
  | 'watching'
  | 'settingUp'
  | 'notReady'
  | 'ready'
  | 'turn'
  | 'away';

export type SpacePersonKind = 'person' | 'bot' | 'openSeat' | 'remote';

export type SpacePersonData = {
  swatch?: GameSeatLook | undefined;
  value?: string | undefined;
  description?: string | undefined;
};

export type SpacePerson = {
  id: string;
  kind: SpacePersonKind;
  name: string;
  deviceCount?: number | undefined;
  you?: boolean | undefined;
  host?: boolean | undefined;
  status?: SpacePersonStatus | undefined;
  muted?: boolean | undefined;
  uri?: string | undefined;
  svg?: string | undefined;
  testId?: string | undefined;
};

export type SpaceGameAction = {
  id: string;
  label: string;
  emphasis?: 'primary' | undefined;
  tone?: 'default' | 'destructive' | undefined;
  disabled?: boolean | undefined;
  onPress: () => void;
  testId?: string | undefined;
};

export type SpaceGameResult = {
  status: string;
  detail?: string | undefined;
  actions: readonly SpaceGameAction[];
};

export type SpaceInGameAside = {
  label: string;
  content: () => JSX.Element;
  testId?: string | undefined;
};

export type SpaceGamePlayers = {
  counts: readonly number[];
  bots: boolean;
};

export type SpaceGameSeat = {
  color?: AvatarSeatColor | undefined;
  turn?: boolean | undefined;
  data?: SpacePersonData | undefined;
};

export type SpaceGameSetup = {
  settings: readonly GameOptionFieldProps[];
  personData?:
    | ((person: SpacePerson) => SpacePersonData | undefined)
    | undefined;
};

export type SpaceGamePlay = {
  status: string;
  detail?: string | undefined;
  board: JSX.Element;
  actions: readonly SpaceGameAction[];
  waiting?: string | undefined;
  seat?: ((person: SpacePerson) => SpaceGameSeat | undefined) | undefined;
  personActions?:
    | ((person: SpacePerson, can: SpaceViewerCan) => readonly SpaceGameAction[])
    | undefined;
};

export type SpaceGame = {
  key: string;
  name: string;
  tagline: string;
  players: SpaceGamePlayers;
  setup: SpaceGameSetup;
  play?: SpaceGamePlay | undefined;
};

export function activityTone(event: SpaceUpdate['event']) {
  switch (event) {
    case 'arrived':
    case 'back':
      return 'arrival';
    case 'left':
    case 'removed':
    case 'away':
      return 'departure';
    case 'stopped':
      return 'ending';
    default:
      return 'game';
  }
}

import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';

export function spaceDataSet(
  base: ComponentDataSet,
  testId: string | undefined
): ComponentDataSet {
  return testId === undefined ? base : { ...base, testid: testId };
}

export type SpacePersonWords = {
  name: (person: SpacePerson) => string;
  role: (person: SpacePerson) => string;
  status: (status: SpacePersonStatus) => string;
  summary: (
    person: SpacePerson,
    status: SpacePersonStatus | undefined,
    data: SpacePersonData | undefined
  ) => readonly string[];
};

export function useSpacePersonWords(): SpacePersonWords {
  const { t } = useLingui();
  const status = (value: SpacePersonStatus): string => {
    const words: Readonly<Record<SpacePersonStatus, string>> = {
      choosing: t`Choosing a game`,
      watching: t`Watching`,
      settingUp: t`Setting up`,
      notReady: t`Not ready`,
      ready: t`Ready`,
      turn: t`Playing now`,
      away: t`Away`,
    };
    return words[value];
  };
  const role = (person: SpacePerson): string => {
    if (person.kind === 'openSeat') return t`Open seat`;
    if (person.kind === 'bot') return t`Bot`;
    if (person.kind === 'remote') return t`Opponent`;
    return person.host === true ? t`Host` : t`Guest`;
  };
  return {
    name: (person) => (person.you === true ? t`You` : person.name),
    role,
    status,
    summary: (person, value, data) => [
      role(person),
      ...(value === undefined ? [] : [status(value)]),
      ...(data?.description === undefined ? [] : [data.description]),
      ...(person.muted === true ? [t`Muted`] : []),
    ],
  };
}
