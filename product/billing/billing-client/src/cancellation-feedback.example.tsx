import type { CancellationFeedback } from '@product/billing-shared/cancellation-feedback';
import { createSignal } from 'solid-js';
import { CancellationFeedbackForm } from './cancellation-feedback-form';

export type FeedbackExampleState =
  | 'new'
  | 'waiting'
  | 'shared'
  | 'offline'
  | 'failure';

function savedAnswer(state: FeedbackExampleState): CancellationFeedback | null {
  if (state === 'offline')
    return { reason: 'low usage', comment: 'Less time to play.' };
  return state === 'waiting' || state === 'shared'
    ? { reason: 'price', comment: 'Maybe next season.' }
    : null;
}

export function CancellationFeedbackExample(props: {
  readonly onDone: () => void;
  readonly state: FeedbackExampleState;
}) {
  let failNext = props.state === 'failure';
  const [saved, setSaved] = createSignal<CancellationFeedback | null>(() =>
    savedAnswer(props.state)
  );
  const offline = () => props.state === 'offline';
  return (
    <CancellationFeedbackForm
      saved={saved()}
      onDone={props.onDone}
      online={!offline()}
      delivery={
        offline() || props.state === 'waiting' ? 'pending' : 'confirmed'
      }
      onSave={async (answer) => {
        if (failNext) {
          failNext = false;
          throw new Error('Feedback storage is temporarily unavailable');
        }
        setSaved(answer);
      }}
    />
  );
}
