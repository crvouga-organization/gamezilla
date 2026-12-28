import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type DenialView,
  Empty,
  type EmptyStateAction,
  Failure,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';

type WayBack = { readonly onReturnToLibrary: () => void };

/**
 * A puzzle, pack, attempt or draft that cannot be shown here: removed for
 * good, or not on this device yet. Either way the puzzles are the way on.
 */
export function ContentUnavailable(
  props: WayBack & {
    readonly cause: 'gone' | 'missing';
    readonly title: string;
    readonly scope?: 'page' | 'section' | undefined;
    readonly testId?: string | undefined;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Failure
      scope={props.scope ?? 'page'}
      title={props.title}
      body={
        props.cause === 'gone'
          ? t`It was removed, or it belongs to another account. Return to puzzles to open another.`
          : t`Return to puzzles, reconnect and open it again. Your saved work is kept.`
      }
      next={{
        label: t`Return to puzzles`,
        onClick: () => props.onReturnToLibrary(),
      }}
      dataSet={props.testId === undefined ? {} : { testid: props.testId }}
    />
  );
}

/** Why the person may not open this, always with a way back to the puzzles. */
export function ContentDenied(
  props: WayBack & { readonly denial: DenialView }
): JSX.Element {
  const { t } = useLingui();
  const back = (): EmptyStateAction => ({
    label: t`Return to puzzles`,
    onClick: () => props.onReturnToLibrary(),
  });
  const forward = (): EmptyStateAction | undefined => {
    const action = props.denial.action;
    return action && { label: action.label, onClick: action.onPress };
  };
  return (
    <Empty
      announce
      scope="page"
      subject={props.denial.subject}
      title={props.denial.title}
      body={props.denial.body}
      action={forward() ?? back()}
      secondaryAction={props.denial.action === undefined ? undefined : back()}
      dataSet={props.denial.dataSet}
    />
  );
}

export function UnreadablePack(
  props: WayBack & { readonly onChooseCopy?: (() => void) | undefined }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Failure
      scope="section"
      title={t`This copy of the pack does not open`}
      body={
        props.onChooseCopy === undefined
          ? t`No earlier copy is kept. Your puzzles themselves are not affected.`
          : t`Your puzzles are not affected. Go back to an earlier copy to keep building.`
      }
      next={
        props.onChooseCopy === undefined
          ? {
              label: t`Return to puzzles`,
              onClick: () => props.onReturnToLibrary(),
            }
          : {
              label: t`Choose a copy`,
              onClick: props.onChooseCopy,
              dataSet: { testid: 'content-pack-choose-copy' },
            }
      }
    />
  );
}
