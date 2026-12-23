import { UserUsername } from '@product/profile-client/user-username';
import {
  DefineBackButton,
  DefineSpaceTitle,
} from '@product/spaces-client/spaces-nav-context';
import { t } from '@lingui/core/macro';
import {
  useGamePresentation,
  useTurnGames,
} from '@platform/turn-game-client/turn-games-context';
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
  const props = page.route;
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  return (
    <>
      <DefineSpaceTitle title={t`Weekly standings`} />
      <DefineBackButton
        label={props.view.person ? t`Weekly standings` : t`Game history`}
        onPress={() =>
          props.choose(
            props.view.person
              ? { week: props.view.week, gameOnly: !!props.view.gameOnly }
              : null
          )
        }
      />
      <WeeklyStandings
        gameId={props.gameId}
        gameName={presentation(rules.byId(props.gameId).initial()).name()}
        sessions={props.model.spaceGames()}
        view={props.view}
        myId={props.myId}
        name={(person) => <UserUsername profileId={person} withAt={false} />}
        identify={(fen) => competitiveGame(rules, fen)}
        title={(fen) => {
          const game = presentation(fen);
          const variant = game.historyVariant?.(fen);
          return variant ? game.name() + ' · ' + variant : game.name();
        }}
        choose={props.choose}
        open={(game) => {
          const record = props.model.spaceRecord(game);
          if (record) props.select(record);
        }}
      />
    </>
  );
}
