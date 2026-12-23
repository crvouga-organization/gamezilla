import { storedText } from '@product/moderation-shared/user-written';
import { Handles } from '@product/test-ids-shared/handles';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import { Entries } from '@platform/ui-records-client/listing';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';

function SearchResultRow(props: {
  readonly user: UserSearchResult;
  readonly query: string;
  readonly render: (user: UserSearchResult, query: string) => JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="unit" testId={Handles.searchResultRow}>
      <Section
        purpose="unit"
        testId={Handles.searchUserResult(storedText(props.user.username))}
      >
        {props.render(props.user, props.query)}
      </Section>
    </Section>
  );
}

export function SearchResultsList(props: {
  readonly results: readonly UserSearchResult[];
  readonly query: string;
  readonly renderUserRow: (
    user: UserSearchResult,
    query: string
  ) => JSX.Element;
}): JSX.Element {
  return (
    <Entries
      purpose="search"
      testId={Handles.searchResults}
      items={props.results}
      identify={(user) => user.userId}
      describe={(user) => (
        <SearchResultRow
          user={user}
          query={props.query}
          render={props.renderUserRow}
        />
      )}
    />
  );
}
