import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  ChoiceOption,
} from '@platform/ui-semantic-client/semantic-selection';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import {
  GameListMenu,
  GameListSearch,
} from '@product/game-ui-client/return-to-game';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { GameHistoryScreenViewProps } from './game-history-screen-view';
import { personalGame } from './history-explorer';
import { HistorySearch, SearchTipsAction } from './history-search-field';

export type SavedGames = {
  active: () => boolean;
  toggle: () => void;
  ready: () => boolean;
  failed: () => boolean;
  loadFailed: () => boolean;
  retry: () => void;
};
export function NoSavedGames() {
  return (
    <Empty
      scope="section"
      subject="history"
      title={<Trans>No saved games here</Trans>}
      body={
        <Trans>
          Open a finished game and choose Save game from its menu. Bookmarks are
          kept on this device.
        </Trans>
      }
      dataSet={{ testid: 'game-history-saved-empty' }}
    />
  );
}
/** A saved-only filter that stays available when the last bookmark is removed. */
export function SavedGamesControl(props: {
  bookmarks: SavedGames | undefined;
}) {
  return (
    <Show when={props.bookmarks}>
      {(saved) => (
        <>
          <Show
            when={saved().loadFailed()}
            fallback={
              <ChoiceOption
                label={t`Saved`}
                name={t`Saved games`}
                selected={saved().active()}
                disabled={!saved().ready()}
                run={saved().toggle}
                dataSet={{ testid: 'game-history-saved' }}
              />
            }
          >
            <Action
              purpose="support"
              scope="item"
              label={t`Retry loading saved games`}
              disabled={!saved().ready()}
              run={saved().retry}
              dataSet={{ testid: 'game-history-saved' }}
            />
          </Show>
          <Show when={saved().failed()}>
            <Narrative purpose="metadata" update="event">
              <Trans>Could not update saved games on this device.</Trans>
            </Narrative>
          </Show>
        </>
      )}
    </Show>
  );
}

function comparable(history: GameHistoryScreenViewProps) {
  return history.records.some(
    (row) =>
      row.outcome && row.outcome !== 'cancelled' && row.outcome !== 'team'
  );
}
/** Destinations available from the archive menu. */
export function ArchiveControls(props: {
  history: GameHistoryScreenViewProps;
}) {
  const go = (open: () => void) => {
    props.history.controls.menu.set(false);
    open();
  };
  return (
    <>
      <Collection scope="sequence">
        <Show when={comparable(props.history)}>
          <Entry
            behavior="open"
            title={t`Compare results`}
            dataSet={{ testid: 'history-compare' }}
            run={() =>
              go(() =>
                props.history.controls.onPerformance({ dimension: 'side' })
              )
            }
          />
        </Show>
        <Show when={props.history.records.some(personalGame)}>
          <Entry
            behavior="open"
            title={t`Explore moves`}
            dataSet={{ testid: 'history-explore' }}
            run={() => go(() => props.history.controls.onLine([]))}
          />
        </Show>
        <Show when={props.history.onWeekly}>
          {(open) => (
            <Entry
              behavior="open"
              title={t`Weekly standings`}
              dataSet={{ testid: 'game-history-weekly' }}
              run={() => go(open())}
            />
          )}
        </Show>
        <Show when={props.history.onTournaments}>
          {(open) => (
            <Entry
              behavior="open"
              title={t`Tournaments`}
              dataSet={{ testid: 'game-history-tournaments' }}
              run={() => go(open())}
            />
          )}
        </Show>
      </Collection>
      {props.history.files?.()}
      {props.history.practice}
    </>
  );
}

/** Opens the history menu and search help. */
export function HistoryActions(props: { history: GameHistoryScreenViewProps }) {
  const history = props.history;
  return (
    <Section purpose="quickActions">
      <Show
        when={
          !history.controls.performance &&
          !history.controls.line &&
          (history.onWeekly ||
            history.onTournaments ||
            history.records.some(personalGame) ||
            comparable(history))
        }
      >
        <GameListMenu
          label={t`History menu`}
          testId="history-menu"
          open={() => history.controls.menu.set(true)}
        />
      </Show>
      <SearchTipsAction history={history} />
    </Section>
  );
}

/** Optional game type and chronological ordering controls. */
export function ListFilters(props: {
  history: GameHistoryScreenViewProps;
  hasTypes: boolean;
  children: JSX.Element;
}) {
  const [expanded, toggle] = createSignal(false);
  const history = props.history;
  const controls = history.controls;
  const sortable = () => !controls.performance && !controls.line;
  const available = () =>
    props.hasTypes || (sortable() && history.records.length > 1);
  const active = () =>
    controls.gameType !== 'all' || (sortable() && controls.oldest());
  return (
    <>
      <GameListSearch
        available={available() || active()}
        active={active()}
        expanded={expanded()}
        label={
          expanded()
            ? t`Hide filters`
            : active()
              ? t`Filters applied`
              : t`Filters`
        }
        toggle={() => toggle(!expanded())}
        testId="history-filters"
      >
        <HistorySearch history={history} />
      </GameListSearch>
      <Show when={sortable() && history.puzzleStats}>
        {(stats) => <Section purpose="quickActions">{stats()()}</Section>}
      </Show>
      <Show when={!sortable() && history.bookmarks}>
        <SavedGamesControl bookmarks={history.bookmarks} />
      </Show>
      <Show when={expanded()}>
        {props.children}
        <Show when={sortable()}>
          <Choice
            purpose="sort"
            accessibleName={t`Sort by date`}
            value={controls.oldest() ? 'old' : 'new'}
            change={(key) => controls.order(key === 'old')}
            options={[
              { key: 'new', label: t`Newest first` },
              { key: 'old', label: t`Oldest first` },
            ]}
          />
        </Show>
      </Show>
    </>
  );
}

/** Request another page without leaving the archive. */
export function OlderGames(
  props: Pick<GameHistoryScreenViewProps, 'loading' | 'onLoadMore'>
): JSX.Element {
  return (
    <Show when={props.onLoadMore}>
      <Action
        scope="item"
        purpose="support"
        label={props.loading ? t`Loading older games…` : t`Load older games`}
        disabled={props.loading}
        run={() => props.onLoadMore?.()}
        dataSet={{ testid: 'game-history-load-more' }}
      />
    </Show>
  );
}
