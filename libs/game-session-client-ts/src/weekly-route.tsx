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
import type { GameHistoryRecord, useGameRecords } from './use-game-records';
import { WeeklyStandings, type WeeklyView } from './weekly-standings-view';

export function WeeklyRoute(props: {
  gameId: string;
  view: WeeklyView;
  model: ReturnType<typeof useGameRecords>;
  myId: string;
  choose: (view: WeeklyView | null) => void;
  select: (record: GameHistoryRecord) => void;
}) {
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
        identify={(fen) => {
          const id = rules.games.find((g) => g.rules.recognizes(fen))?.rules.id;
          if (!id || presentation(fen).teamResultLabel?.(fen)) return undefined;
          return id;
        }}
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
