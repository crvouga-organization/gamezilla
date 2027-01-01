import { createSteadyEffect } from '@platform/clock-client/steady';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { type Accessor, createSignal } from 'solid-js';

/** A review expires with its prerequisites. Once submitted, keep observing
 * the result even if the operation itself changes them. */
export function createPrivacyConfirmation(options: {
  reviewing: Accessor<boolean>;
  allowed: Accessor<boolean>;
  cancel: () => void;
  submit: () => Promise<void>;
  unavailable: Accessor<string>;
}) {
  const [stage, setStage] = createSignal<'review' | 'pending' | 'complete'>(
    'review'
  );
  const invalid = () => stage() === 'review' && !options.allowed();
  createSteadyEffect(
    () => options.reviewing() && invalid(),
    (expired) => {
      if (expired) options.cancel();
    }
  );
  return {
    visible: () => options.reviewing() && !invalid(),
    pending: () => stage() === 'pending',
    close: () => {
      options.cancel();
      if (stage() === 'complete') setStage('review');
    },
    submit: async () => {
      if (!options.reviewing() || stage() !== 'review' || !options.allowed())
        throw explained(options.unavailable());
      setStage('pending');
      try {
        await options.submit();
        setStage(options.reviewing() ? 'complete' : 'review');
      } catch (error) {
        setStage('review');
        throw error;
      }
    },
  };
}
