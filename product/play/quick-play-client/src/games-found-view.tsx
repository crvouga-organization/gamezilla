import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
  type Option,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { GameFound } from './game-search';
import type { QuickPlayKind } from './quick-play-kind';

const GAME_FOUND_TEST_ID = 'game-found';

export type GamesFoundViewProps = {
  readonly found: readonly GameFound[];
  readonly onPlay: (game: string, kind: QuickPlayKind) => void;
};

type GameFoundEntryProps = {
  readonly found: GameFound;
  readonly onPlay: GamesFoundViewProps['onPlay'];
};

function GameFoundEntry(props: GameFoundEntryProps): JSX.Element {
  const { t } = useLingui();
  const name = () => props.found.game.name;
  const play = (kind: QuickPlayKind) => props.onPlay(props.found.game.id, kind);
  const alternatives = (): Option[] => {
    if (props.found.starts !== 'computer') return [];
    const actions: Option[] = [];
    const { kinds } = props.found.game;
    if (kinds.includes('person'))
      actions.push({
        task: 'find-match',
        label: t`Find match`,
        run: () => play('person'),
      });
    if (kinds.includes('puzzle'))
      actions.push({
        task: 'puzzle',
        label: t`Puzzle`,
        run: () => play('puzzle'),
      });
    return actions;
  };
  const description = () => {
    if (props.found.starts === 'computer') return t`Play a bot`;
    return props.found.starts === 'person' ? t`Find a match` : undefined;
  };
  const more = () => {
    const actions = alternatives();
    if (actions.length === 0) return;
    return (
      <Options
        scope="game"
        name={t`More ways to play ${name()}`}
        actions={actions}
      />
    );
  };
  return (
    <Entry
      behavior="open"
      identity={<GamePicture game={props.found.game.id} />}
      title={props.found.starts === 'puzzle' ? t`${name()} puzzle` : name()}
      description={description()}
      pressDataSet={{ testid: `${GAME_FOUND_TEST_ID}-${props.found.game.id}` }}
      run={() => play(props.found.starts)}
      secondaryAction={more()}
    />
  );
}

/** The games a search named, ahead of the people it found. */
export function GamesFoundView(props: GamesFoundViewProps): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={<Trans>Games</Trans>}
      dataSet={{ testid: GAME_FOUND_TEST_ID }}
    >
      <For each={props.found} keyed={(each) => each.game.id}>
        {(each) => <GameFoundEntry found={each()} onPlay={props.onPlay} />}
      </For>
    </Collection>
  );
}
