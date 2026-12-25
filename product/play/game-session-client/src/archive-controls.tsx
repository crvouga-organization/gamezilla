import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Show } from 'solid-js';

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
          Open a replay and choose Save game from the replay menu. Bookmarks are
          kept on this device.
        </Trans>
      }
      dataSet={{ testid: 'game-history-saved-empty' }}
    />
  );
}
function SavedGamesControl(props: { bookmarks: SavedGames | undefined }) {
  return (
    <Show when={props.bookmarks}>
      {(saved) => (
        <>
          <Action
            purpose="support"
            scope="item"
            label={
              saved().loadFailed()
                ? t`Retry loading saved games`
                : saved().active()
                  ? t`Show all games`
                  : t`Saved games`
            }
            disabled={!saved().ready()}
            run={() =>
              saved().loadFailed() ? saved().retry() : saved().toggle()
            }
            dataSet={{ testid: 'game-history-saved' }}
          />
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

export function ArchiveControls(props: {
  bookmarks: SavedGames | undefined;
  populated: boolean;
  onTournaments?: (() => void) | undefined;
  onWeekly: (() => void) | undefined;
}) {
  return (
    <Section purpose="quickActions">
      <Show when={props.onTournaments}>
        <Action
          purpose="support"
          scope="item"
          dataSet={{ testid: 'game-history-tournaments' }}
          label={t`Tournaments`}
          run={() => props.onTournaments?.()}
        />
      </Show>
      <Show when={props.onWeekly}>
        <Action
          purpose="support"
          scope="item"
          dataSet={{ testid: 'game-history-weekly' }}
          label={t`Weekly standings`}
          run={() => props.onWeekly?.()}
        />
      </Show>
      <Show
        when={props.bookmarks && (props.bookmarks.active() || props.populated)}
      >
        <SavedGamesControl bookmarks={props.bookmarks} />
      </Show>
    </Section>
  );
}
