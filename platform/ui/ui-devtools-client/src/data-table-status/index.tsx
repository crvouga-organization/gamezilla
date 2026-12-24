import { useLingui } from '@platform/lingui-solid-client/macro';
import type { PageView } from '@platform/ui-devtools-shared/data-table-page-load';
import {
  Empty,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';

export const DATA_TABLE_SHELL_CLASS =
  'flex-1 min-h-0 min-w-0 self-stretch cardPaint overflow-hidden';

/**
 * Table loading, empty and retryable failure presentation. The caller supplies the page view and retry action; this component never loads data itself.
 */
export function DataTableStatusBody<T>(props: {
  readonly view: PageView<T>;
  readonly onRetry: () => void;
  readonly emptyTitle: JSX.Element;
  readonly emptyBody: JSX.Element | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const content = (): JSX.Element => {
    const view = props.view;
    if (view.status === 'loading') {
      return <Loading scope="section" caption={t`Loading…`} />;
    }
    if (view.status === 'error') {
      return (
        <Failure
          scope="section"
          title={t`Failed to load`}
          body={view.message}
          retry={{ onClick: props.onRetry }}
        />
      );
    }
    return (
      <Empty scope="section" title={props.emptyTitle} body={props.emptyBody} />
    );
  };
  return (
    <div class="box grow min-h-0 min-w-0 self-stretch items-center justify-center">
      {content()}
    </div>
  );
}
