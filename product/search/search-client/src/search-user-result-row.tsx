import { deferredComponent } from '@platform/async-client/deferred-component';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { useSearchResultSlots } from './search-result-slots';

const UserSearchResultRow = deferredComponent(
  () => import('@product/user-search-client/user-search-result-row'),
  'UserSearchResultRow'
);

/** One person's result row: the slot another sub fills, or avatar + username. */
export function SearchUserResultRow(props: {
  readonly user: UserSearchResult;
  /** What was typed, for the row to emphasise where it matched. */
  readonly query: string;
}): JSX.Element {
  const slots = useSearchResultSlots();
  return (
    <Show
      when={slots.userRow}
      fallback={<UserSearchResultRow user={props.user} />}
    >
      {(userRow) => <>{userRow()(props.user, props.query)}</>}
    </Show>
  );
}
