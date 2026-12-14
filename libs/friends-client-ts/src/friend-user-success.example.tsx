import { createSignal } from 'solid-js';
import {
  FriendUserScreenView,
  type FriendUserScreenViewProps,
} from './friend-user-screen-view';

export function FriendUserScenario(input: {
  person: FriendUserScreenViewProps;
  answersConfirm: boolean;
}) {
  const [status, setStatus] = createSignal(() => input.person.status);
  const [confirming, setConfirming] = createSignal(
    () => input.person.confirming
  );
  const remove = async () => {
    await input.person.onRemove();
    setStatus('none');
  };
  const block = async () => {
    await input.person.onBlock();
    setStatus('blocked_by_me');
  };
  const relationship = () =>
    input.answersConfirm ? status() : input.person.status;
  const decision = () =>
    input.answersConfirm ? confirming() : input.person.confirming;
  const removeFriend = () =>
    input.answersConfirm ? remove() : input.person.onRemove();
  const blockFriend = () =>
    input.answersConfirm ? block() : input.person.onBlock();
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
      tabsContent={input.person.tabsContent}
      onSelectTab={input.person.onSelectTab}
      onShareProfile={input.person.onShareProfile}
      onRetry={input.person.onRetry}
      onChanged={input.person.onChanged}
      onRequestRemove={input.person.onRequestRemove}
      onRequestBlock={input.person.onRequestBlock}
      status={relationship()}
      confirming={decision()}
      onRemove={removeFriend}
      onBlock={blockFriend}
      onCancelConfirm={() => {
        input.person.onCancelConfirm();
        if (input.answersConfirm) setConfirming(null);
      }}
    />
  );
}
