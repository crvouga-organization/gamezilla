import { storedText } from '@libs/moderation-shared-ts/user-written';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import { Entries } from '@pkgs/ui-records-client-ts/listing';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';

function SearchResultRow(props: {
  readonly user: UserSearchResult;
  readonly query: string;
  readonly render: (user: UserSearchResult, query: string) => JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="unit" testId={Handles.searchResultRow}>
      <Section
        purpose="contained"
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
