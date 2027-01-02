import type { ReportReason } from '@product/friends-shared/block-user-mutation';
import {
  FriendLiveSpaceJoinView,
  FriendLiveSpaceStatusView,
} from '@product/spaces-client/friend-live-space';
import { Handles } from '@product/test-ids-shared/handles';
import { createSignal } from 'solid-js';
import { expect, fn, within } from 'storybook/test';
import {
  FriendUserScreenView,
  type FriendUserScreenViewProps,
} from './friend-user-screen-view';

function useScenarioDecisions(input: {
  person: FriendUserScreenViewProps;
  answersConfirm: boolean;
}) {
  const [status, setStatus] = createSignal(() => input.person.status);
  const [confirming, setConfirming] = createSignal(
    () => input.person.confirming
  );
  const finishBlock = async (run: () => Promise<void>) => {
    await run();
    setStatus('blocked_by_me');
  };
  return {
    status: () => (input.answersConfirm ? status() : input.person.status),
    confirming: () =>
      input.answersConfirm ? confirming() : input.person.confirming,
    onRemove: async () => {
      await input.person.onRemove();
      if (input.answersConfirm) setStatus('none');
    },
    onBlock: () =>
      input.answersConfirm
        ? finishBlock(input.person.onBlock)
        : input.person.onBlock(),
    onReport: (reason: ReportReason) =>
      input.answersConfirm
        ? finishBlock(() => input.person.onReport(reason))
        : input.person.onReport(reason),
    onCancelConfirm: () => {
      input.person.onCancelConfirm();
      if (input.answersConfirm) setConfirming(null);
    },
  };
}

export function FriendUserScenario(input: {
  person: FriendUserScreenViewProps;
  answersConfirm: boolean;
}) {
  const decisions = useScenarioDecisions(input);
  return (
    <FriendUserScreenView
      presence={input.person.presence}
      profile={input.person.profile}
      requestOutcome={input.person.requestOutcome}
      actions={input.person.actions}
      denial={input.person.denial}
      notice={input.person.notice}
      profileView={input.person.profileView}
      liveStatus={input.person.liveStatus}
      liveAction={input.person.liveAction}
      headToHead={input.person.headToHead}
      tabsContent={input.person.tabsContent}
      tabs={input.person.tabs}
      onShareProfile={input.person.onShareProfile}
      onRetry={input.person.onRetry}
      onChanged={input.person.onChanged}
      onRequestRemove={input.person.onRequestRemove}
      onRequestBlock={input.person.onRequestBlock}
      onRequestReport={input.person.onRequestReport}
      status={decisions.status()}
      confirming={decisions.confirming()}
      onRemove={decisions.onRemove}
      onBlock={decisions.onBlock}
      onReport={decisions.onReport}
      onCancelConfirm={decisions.onCancelConfirm}
    />
  );
}

type ProfileCanvas = { readonly canvasElement: HTMLElement };

export async function checkLongName({ canvasElement }: ProfileCanvas) {
  const canvas = within(canvasElement);
  const handle = `@${'w'.repeat(32)}`;
  const title = canvas.getByRole('heading', { level: 1, name: 'Player' });
  const heading = await canvas.findByRole('heading', { name: handle });
  await expect(heading).toHaveAttribute(
    'data-testid',
    Handles.friendUserUsername
  );
  await canvasElement.ownerDocument.fonts.ready;
  await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
  await expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
  await expect(heading.scrollHeight).toBeLessThanOrEqual(heading.clientHeight);
}

export function checkFriendsList(state: 'visible' | 'private' | 'empty') {
  return async ({ canvasElement }: ProfileCanvas) => {
    const canvas = within(canvasElement);
    if (state === 'visible') {
      await expect(
        await canvas.findByRole('link', { name: /^@jordan_plays/ })
      ).toBeVisible();
      return;
    }
    const hidden = state === 'private';
    const title = hidden ? 'Friends list is private' : 'No visible friends';
    const other = hidden ? 'No visible friends' : 'Friends list is private';
    await expect(await canvas.findByText(title)).toBeVisible();
    await expect(canvas.queryByText(other)).toBeNull();
    await expect(canvas.queryByText('No friends yet')).toBeNull();
    await expect(canvas.queryAllByRole('link', { name: /^@/ })).toHaveLength(0);
    if (!hidden) await expect(canvas.queryByText(/mutual friend/i)).toBeNull();
  };
}

/** The line a friend's profile shows while they host a live space. */
export const HostingFriendStatus = () => (
  <FriendLiveSpaceStatusView hosting title="Friday chess" />
);

/** The button that joins the live space a friend is hosting. */
export const HostingFriendJoin = () => (
  <FriendLiveSpaceJoinView action="join" prominent onPress={fn()} />
);
