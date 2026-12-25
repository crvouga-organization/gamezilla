import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  type Option,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import {
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
  SpaceCardTestIds,
} from './space-card-types';

type CardActionFlags = {
  readonly showCopy: boolean;
  readonly showRename: boolean;
  readonly showStop: boolean;
  readonly showLeave: boolean;
};

function cardActionFlags(
  space: SpaceCardDetailsData,
  actions: SpaceCardQuickActions | undefined
): CardActionFlags {
  const showStop = space.canStop === true && actions?.onStop !== undefined;
  return {
    showCopy: actions?.onCopyLink !== undefined,
    showRename: space.canRename === true && actions?.onRename !== undefined,
    showStop,
    showLeave:
      !showStop && space.canLeave === true && actions?.onLeave !== undefined,
  };
}

type CardMenuWords = {
  readonly copyLink: string;
  readonly renameSpace: string;
  readonly leaveSpace: string;
  readonly stopSpace: string;
};

function buildSpaceCardMenuActions(args: {
  readonly spaceId: string;
  readonly flags: CardActionFlags;
  readonly actions: SpaceCardQuickActions | undefined;
  readonly words: CardMenuWords;
  readonly copyLink: () => void;
}): readonly Option[] {
  const { spaceId, flags, actions, words } = args;
  const options: Option[] = [];
  if (flags.showCopy) {
    options.push({
      task: 'copy-link',
      label: words.copyLink,
      run: args.copyLink,
      dataSet: { testid: SpaceCardTestIds.copyLink(spaceId) },
    });
  }
  if (flags.showRename) {
    options.push({
      task: 'rename',
      label: words.renameSpace,
      run: () => actions?.onRename?.(spaceId),
      dataSet: { testid: SpaceCardTestIds.rename(spaceId) },
    });
  }
  if (flags.showLeave) {
    options.push({
      task: 'leave',
      label: words.leaveSpace,
      run: () => actions?.onLeave?.(spaceId),
      dataSet: { testid: SpaceCardTestIds.leave(spaceId) },
    });
  }
  if (flags.showStop) {
    options.push({
      task: 'stop',
      label: words.stopSpace,
      run: () => actions?.onStop?.(spaceId),
      dataSet: { testid: SpaceCardTestIds.stop(spaceId) },
    });
  }
  return options;
}

function useCopySpaceLink(
  actions: () => SpaceCardQuickActions | undefined
): (spaceId: string) => void {
  const { t } = useLingui();
  const report = useOutcome();
  return (spaceId) => {
    void Promise.resolve()
      .then(() => actions()?.onCopyLink?.(spaceId))
      .then(
        () => report({ result: 'completed', message: t`Link copied` }),
        () => report({ result: 'failed', message: t`Couldn't copy the link` })
      );
  };
}

/**
 * What else can be done with a space besides going into it, on a phone row
 * and a desktop card alike: Copy link, then Rename for its host, then the
 * one way out the viewer has (Leave space for a guest, Stop space for the
 * host). Stopping and leaving sit last, in the destructive tone, and are
 * confirmed before they act. Copying has nothing to show for itself, so it
 * always says how it went.
 */
export function SpaceCardActionsMenu(props: {
  readonly space: SpaceCardDetailsData;
  readonly actions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const copyLink = useCopySpaceLink(() => props.actions);
  const menuActions = createMemo(() =>
    buildSpaceCardMenuActions({
      spaceId: props.space.spaceId,
      flags: cardActionFlags(props.space, props.actions),
      actions: props.actions,
      words: {
        copyLink: t`Copy link`,
        renameSpace: t`Rename`,
        leaveSpace: t`Leave space`,
        stopSpace: t`Stop space`,
      },
      copyLink: () => copyLink(props.space.spaceId),
    })
  );
  return (
    <Show when={menuActions().length > 0}>
      <Section purpose="more">
        <Options
          scope="entry"
          name={t`More for ${props.space.title}`}
          actions={menuActions()}
          dataSet={{ testid: SpaceCardTestIds.menu(props.space.spaceId) }}
        />
      </Section>
    </Show>
  );
}
