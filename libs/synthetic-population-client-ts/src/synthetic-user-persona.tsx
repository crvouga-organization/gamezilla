import type {
  Persona,
  SkillLevel,
} from '@libs/synthetic-population-shared-ts/persona';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useGameName } from './game-names';

export function useSkillLabel(): (level: SkillLevel) => string {
  const { t } = useLingui();
  const labels: Record<SkillLevel, () => string> = {
    beginner: () => t`Beginner`,
    casual: () => t`Casual`,
    intermediate: () => t`Intermediate`,
    strong: () => t`Strong`,
  };
  return (level) => labels[level]();
}

function useFavoriteGames(): (persona: Persona) => string {
  const gameName = useGameName();
  return (persona) => persona.favoriteGames.map(gameName).join(', ');
}

export function usePersonaCaption(): (persona: Persona) => string {
  const { t } = useLingui();
  const skill = useSkillLabel();
  const favoriteGames = useFavoriteGames();
  return (persona) => {
    const region = persona.homeRegion;
    const level = skill(persona.skillLevel);
    const games = favoriteGames(persona);
    return persona.favoriteGames.length === 0
      ? t`${region} · ${level}`
      : t`${region} · ${level} · Favorite games: ${games}`;
  };
}

function hour(value: number): string {
  return `${String(value).padStart(2, '0')}:00`;
}

/**
 * Who a Synthetic User is as a player: home region, skill level, favorite
 * games, daily schedule and thinking time. A user recorded before personas
 * says so instead.
 */
export function SyntheticUserPersona(props: {
  persona: Persona | null;
}): JSX.Element {
  const { t } = useLingui();
  const skill = useSkillLabel();
  const favoriteGames = useFavoriteGames();
  return (
    <Collection scope="topic" title={<Trans>Persona</Trans>}>
      <Show
        when={props.persona}
        fallback={
          <Entry
            behavior="read"
            title={<Trans>Persona</Trans>}
            value={t`Not recorded for this Synthetic User`}
            valueKind="details"
            dataSet={{ testid: 'synthetic-user-persona-missing' }}
          />
        }
      >
        {(persona) => (
          <>
            <Entry
              behavior="read"
              title={<Trans>Home region</Trans>}
              value={persona().homeRegion}
              dataSet={{ testid: 'synthetic-user-persona-region' }}
            />
            <Entry
              behavior="read"
              title={<Trans>Skill level</Trans>}
              value={skill(persona().skillLevel)}
              dataSet={{ testid: 'synthetic-user-persona-skill' }}
            />
            <Entry
              behavior="read"
              title={<Trans>Favorite games</Trans>}
              value={favoriteGames(persona())}
              valueKind="details"
            />
            <Entry
              behavior="read"
              title={<Trans>Daily schedule</Trans>}
              value={`${hour(persona().dailySchedule.startHour)}–${hour(persona().dailySchedule.endHour)} ${persona().dailySchedule.timeZone}`}
              valueKind="details"
            />
            <Entry
              behavior="read"
              title={<Trans>Thinking time</Trans>}
              value={t`${persona().thinkingTime.minMs / 1000}–${persona().thinkingTime.maxMs / 1000} seconds a move`}
              valueKind="details"
            />
          </>
        )}
      </Show>
    </Collection>
  );
}
