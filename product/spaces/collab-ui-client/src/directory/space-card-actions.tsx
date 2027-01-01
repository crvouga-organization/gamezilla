import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOperation } from '@platform/ui-semantic-client/semantic-action';
import {
  type Option,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import {
  type SpaceCardDetailsData,
  type SpaceCardQuickActions,
  SpaceCardTestIds,
} from './space-card-types';

type CardActionFlags = {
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
    showRename: space.canRename === true && actions?.onRename !== undefined,
    showStop,
    showLeave:
      !showStop && space.canLeave === true && actions?.onLeave !== undefined,
  };
}

type CardMenuWords = {
  readonly renameSpace: string;
  readonly leaveSpace: string;
  readonly stopSpace: string;
};

function buildSpaceCardMenuActions(args: {
  readonly spaceId: string;
  readonly flags: CardActionFlags;
  readonly actions: SpaceCardQuickActions | undefined;
  readonly words: CardMenuWords;
  readonly copyLink: Option | undefined;
}): readonly Option[] {
  const { spaceId, flags, actions, words } = args;
  const options: Option[] = [];
  if (args.copyLink) options.push(args.copyLink);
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

type SpaceCardActionsProps = {
  readonly space: SpaceCardDetailsData;
  readonly actions?: SpaceCardQuickActions | undefined;
};

function useCopySpaceLink(props: SpaceCardActionsProps) {
  const { t } = useLingui();
  const [ready, setReady] = createSignal(false);
  const prepare = () => props.actions?.prepareCopyLink?.(props.space.spaceId);
  const label = () => (prepare() ? t`Prepare link` : t`Copy link`);
  const copy = useOperation({
    operation: async (allowDeparture) => {
      allowDeparture();
      const prepareLink = prepare();
      if (prepareLink) {
        await prepareLink();
        setReady(true);
        return 'handled';
      }
      setReady(false);
      const copyLink = props.actions?.onCopyLink;
      if (!copyLink) return 'declined';
      await copyLink(props.space.spaceId);
      return undefined;
    },
    get labels() {
      return {
        idle: label(),
        error: prepare()
          ? t`Couldn't prepare the link`
          : t`Couldn't copy the link`,
        success: t`Link copied`,
      };
    },
    outcome: 'copy',
  });
  const run = () => void copy.run();
  const option = (): Option | undefined => {
    if (!props.actions?.onCopyLink) return undefined;
    return {
      task: prepare() ? 'share' : 'copy-link',
      label: label(),
      run,
      dataSet: { testid: SpaceCardTestIds.copyLink(props.space.spaceId) },
    };
  };
  return {
    ready,
    preparing: () => copy.phase() === 'loading' && prepare() !== undefined,
    close: () => setReady(false),
    run,
    option,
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
export function SpaceCardActionsMenu(
  props: SpaceCardActionsProps
): JSX.Element {
  const { t } = useLingui();
  const copy = useCopySpaceLink(props);
  const menuActions = createMemo(() =>
    buildSpaceCardMenuActions({
      spaceId: props.space.spaceId,
      flags: cardActionFlags(props.space, props.actions),
      actions: props.actions,
      words: {
        renameSpace: t`Rename`,
        leaveSpace: t`Leave space`,
        stopSpace: t`Stop space`,
      },
      copyLink: copy.option(),
    })
  );
  return (
    <Show when={menuActions().length > 0}>
      <Section purpose="more">
        <Show
          when={!copy.preparing()}
          fallback={<Loading scope="operation" label={t`Preparing link…`} />}
        >
          <Options
            scope="entry"
            name={t`More for ${props.space.title}`}
            actions={menuActions()}
            dataSet={{ testid: SpaceCardTestIds.menu(props.space.spaceId) }}
          />
        </Show>
      </Section>
      <Show when={copy.ready()}>
        <Confirmation
          visible
          consequence="change"
          title={t`Link ready`}
          message={t`Anyone with the link can join ${props.space.title} while you're online.`}
          confirmLabel={t`Copy link`}
          onConfirm={copy.run}
          onCancel={copy.close}
        />
      </Show>
    </Show>
  );
}
