import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';
import type { SpaceAudience } from './use-space-discovery';

export type SpaceShareMode = 'native' | 'copy';

export type SpaceSharingPanelProps = {
  readonly onPrepare?: (() => Promise<void>) | undefined;
  readonly localOnly?: boolean | undefined;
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
  /** Joining by link and being listed in Discover are independent. */
  readonly audience?: SpaceAudience | undefined;
};

function InvitationAudience(
  props: Pick<SpaceSharingPanelProps, 'audience' | 'youHost'>
): JSX.Element {
  return (
    <Section purpose="sequence">
      <Narrative purpose="body">
        <Switch
          fallback={
            <Trans>
              The host must be online. Sharing a link doesn’t change who can
              join.
            </Trans>
          }
        >
          <Match when={props.audience?.visibility === 'private'}>
            <PrivateAudience youHost={props.youHost} />
          </Match>
          <Match when={props.audience?.visibility === 'public'}>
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
          </Match>
        </Switch>
      </Narrative>
      <Show
        when={
          props.audience?.visibility === 'public' &&
          props.audience.anyone === true
        }
      >
        <Narrative purpose="annotation">
          <Trans>
            People you don’t know can also find this space in Discover.
          </Trans>
        </Narrative>
      </Show>
    </Section>
  );
}

function PrivateAudience(props: Pick<SpaceSharingPanelProps, 'youHost'>) {
  return (
    <Show
      when={props.youHost}
      fallback={
        <Trans>
          This space is private. Only the host’s friends and people with access
          can join while the host is online.
        </Trans>
      }
    >
      <Trans>
        This space is private. Only your friends and people with access can join
        while you’re online.
      </Trans>
    </Show>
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

/** Invite by name or link without changing who can find the space. */
export function SpaceSharingPanel(props: SpaceSharingPanelProps): JSX.Element {
  const { t } = useLingui();
  const { shareButton, nativeShare, prepared } = useShareButton(props);
  return (
    <Section purpose="workflow">
      <InvitationAudience audience={props.audience} youHost={props.youHost} />
      <Show when={props.localOnly && props.youHost && props.onPrepare}>
        <Narrative purpose="annotation">
          <Trans>Prepare a link to see this space on your other devices.</Trans>
        </Narrative>
      </Show>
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
    </Section>
  );
}
