import type { ReportReason } from '@product/friends-shared/block-user-mutation';
import { createSignal } from 'solid-js';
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
      addFailureCode={input.person.addFailureCode}
      denial={input.person.denial}
      notice={input.person.notice}
      profileView={input.person.profileView}
      liveStatus={input.person.liveStatus}
      liveAction={input.person.liveAction}
      headToHead={input.person.headToHead}
      tabsContent={input.person.tabsContent}
      onSelectTab={input.person.onSelectTab}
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
