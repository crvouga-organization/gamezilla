import { UserUsername } from '@libs/profile-client-ts/user-username';
import {
  DefineBackButton,
  DefineSpaceTitle,
} from '@libs/spaces-client-ts/spaces-nav-context';
import { t } from '@lingui/core/macro';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { TournamentRoute } from './tournament-route';
import type { GameHistoryRecord, useGameRecords } from './use-game-records';
import { competitiveGame } from './weekly-standings';
import { WeeklyStandings, type WeeklyView } from './weekly-standings-view';

export type StandingsProps = {
  onPlayFriends?: (() => void) | undefined;
  gameId: string;
  modeControl?: (() => JSX.Element) | undefined;
  view: WeeklyView;
  model: Pick<ReturnType<typeof useGameRecords>, 'spaceGames' | 'spaceRecord'>;
  backLabel?: string | undefined;
  myId: string;
  choose: (view: WeeklyView | null) => void;
  select: (record: GameHistoryRecord) => void;
};
export function WeeklyRoute(props: StandingsProps) {
  return (
    <Show
      when={props.view.tournament !== undefined}
      fallback={<WeeklyPage route={props} />}
    >
      <TournamentRoute route={props} />
    </Show>
  );
}

function WeeklyPage(page: { route: StandingsProps }) {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  return (
    <>
      <DefineSpaceTitle title={t`Weekly standings`} />
      <DefineBackButton
        label={page.route.view.person ? t`Weekly standings` : t`Game history`}
        onPress={() =>
          page.route.choose(
            page.route.view.person
              ? {
                  week: page.route.view.week,
                  gameOnly: !!page.route.view.gameOnly,
                }
              : null
          )
        }
      />
      <WeeklyStandings
        gameId={page.route.gameId}
        gameName={presentation(rules.byId(page.route.gameId).initial()).name()}
        sessions={page.route.model.spaceGames()}
        view={page.route.view}
        myId={page.route.myId}
        name={(person) => <UserUsername profileId={person} withAt={false} />}
        identify={(fen) => competitiveGame(rules, fen)}
        title={(fen) => {
          const game = presentation(fen);
          const variant = game.historyVariant?.(fen);
          return variant ? game.name() + ' · ' + variant : game.name();
        }}
        choose={page.route.choose}
        open={(game) => {
          const record = page.route.model.spaceRecord(game);
          if (record) page.route.select(record);
        }}
      />
    </>
  );
}
