import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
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
  const name = (): string => props.found.game.name;
  return (
    <Show
      when={props.found.starts === 'computer'}
      fallback={
        <Entry
          behavior="open"
          identity={<GamePicture game={props.found.game.id} />}
          title={props.found.starts === 'puzzle' ? t`${name()} puzzle` : name()}
          description={
            props.found.starts === 'person' ? t`Find a match` : undefined
          }
          pressDataSet={{
            testid: `${GAME_FOUND_TEST_ID}-${props.found.game.id}`,
          }}
          run={() => props.onPlay(props.found.game.id, props.found.starts)}
        />
      }
    >
      <Section purpose="queryResult">
        <Entry
          behavior="read"
          identity={<GamePicture game={props.found.game.id} />}
          title={name()}
        />
        <NamedGameActions found={props.found} onPlay={props.onPlay} />
      </Section>
    </Show>
  );
}

function NamedGameActions(props: GameFoundEntryProps): JSX.Element {
  const { t } = useLingui();
  const name = (): string => props.found.game.name;
  return (
    <Section purpose="queryActions">
      <Action
        scope="task"
        purpose="primary"
        label={t`Play a bot`}
        name={t`Play a bot · ${name()}`}
        dataSet={{ testid: `${GAME_FOUND_TEST_ID}-${props.found.game.id}` }}
        run={() => props.onPlay(props.found.game.id, 'computer')}
      />

      <Show when={props.found.game.kinds.includes('person')}>
        <Action
          scope="task"
          purpose="alternative"
          label={t`Find match`}
          name={t`Find match · ${name()}`}
          run={() => props.onPlay(props.found.game.id, 'person')}
        />
      </Show>
      <Show when={props.found.game.kinds.includes('puzzle')}>
        <Action
          scope="task"
          purpose="alternative"
          label={t`Puzzle`}
          name={t`Puzzle · ${name()}`}
          run={() => props.onPlay(props.found.game.id, 'puzzle')}
        />
      </Show>
    </Section>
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
