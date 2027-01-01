import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { SpaceDiscovery } from './use-space-discovery';

export type SpaceShareMode = 'native' | 'copy';

export type SpaceSharingPanelProps = {
  readonly onPrepare?: (() => Promise<void>) | undefined;
  /** Shares the space via the built-in share API or copies the link to the clipboard. */
  readonly onShare: () => Promise<void>;
  /** `'native'` invokes the OS/browser share sheet; `'copy'` copies the link with a toast. */
  readonly shareMode?: SpaceShareMode | undefined;
  /** The host may add people. */
  readonly canManage: boolean;
  /** The add-person trigger button, placed above Share while `canManage`. */
  readonly addPeople?: JSX.Element;
  /** Feedback after adding a person, or the search-denial notice when blocked. */
  readonly addPeopleFeedback?: JSX.Element;
  /** Whether the viewer hosts this space. */
  readonly youHost?: boolean | undefined;
  /** Lets the host show the space to strangers; unset where they may not. */
  readonly discovery?: SpaceDiscovery | undefined;
};

function AnyoneCanFind(props: {
  readonly discovery: SpaceDiscovery;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic">
      <PreferenceToggle
        title={t`Let anyone find this space`}
        description={t`When this is on, people you don't know see it under Discover and can join. Your friends can always see it.`}
        value={props.discovery.anyone === true}
        disabled={props.discovery.anyone === undefined}
        change={(anyone) => props.discovery.change(anyone)}
        switchDataSet={{ testid: Handles.spaceLetAnyoneFind }}
      />
    </Collection>
  );
}

function useShareButton(props: SpaceSharingPanelProps) {
  const { t } = useLingui();
  const nativeShare = () => props.shareMode === 'native';
  const [prepared, setPrepared] = createSignal(false);
  const shareButton = useOperation({
    operation: async (allowDeparture, whilePersonDecides) => {
      const prepare = props.onPrepare;
      if (prepare) {
        allowDeparture();
        await prepare();
        setPrepared(true);
        return 'handled';
      }
      setPrepared(false);
      if (nativeShare()) await whilePersonDecides(props.onShare());
      else await props.onShare();
      return undefined;
    },
    get outcome() {
      return nativeShare() ? undefined : 'copy';
    },
    get labels() {
      if (props.onPrepare)
        return {
          idle: t`Prepare link`,
          loading: t`Preparing link…`,
          error: t`Couldn't prepare the link`,
        };
      return nativeShare()
        ? {
            idle: t`Share link`,
            loading: t`Sharing…`,
            error: t`Couldn't share`,
          }
        : {
            idle: t`Copy link`,
            loading: t`Copying…`,
            success: t`Link copied`,
            error: t`Couldn't copy`,
          };
    },
  });
  return { shareButton, nativeShare, prepared };
}

/** The action bar (Add person + the space link) above the space's live people list. */
export function SpaceSharingPanel(props: SpaceSharingPanelProps): JSX.Element {
  const { t } = useLingui();
  const { shareButton, nativeShare, prepared } = useShareButton(props);
  return (
    <Section purpose="actions">
      <Section purpose="moreActions" name={t`Share this space`}>
        <Show when={props.canManage}>{props.addPeople}</Show>
        <Action
          scope="choice"
          purpose="primary"
          operation={shareButton}
          task={nativeShare() ? 'share' : 'copy'}
          dataSet={{ testid: Handles.spaceCopyLink }}
        />
      </Section>
      <Show when={prepared() && !props.onPrepare}>
        <Narrative purpose="annotation" meaning="success" update="event">
          <Trans>Link ready</Trans>
        </Narrative>
      </Show>
      <Show when={props.canManage}>{props.addPeopleFeedback}</Show>
      <Narrative purpose="annotation">
        <Show
          when={props.youHost === true}
          fallback={
            <Trans>
              Anyone with the link can join while the host is online.
            </Trans>
          }
        >
          <Trans>
            Anyone with the link can join while you're online. Stopping the
            space turns the link off.
          </Trans>
        </Show>
      </Narrative>
      <Show when={props.discovery}>
        {(discovery) => <AnyoneCanFind discovery={discovery()} />}
      </Show>
    </Section>
  );
}
