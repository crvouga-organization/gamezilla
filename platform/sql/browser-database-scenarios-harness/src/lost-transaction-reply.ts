import type { OnTheWay } from '@platform/browser-model-harness/messages';

// Lose the reply on its way to the caller. The owner has already run BEGIN
// and must still release the transaction before the next request can run.
export function loseFirstTransactionReply() {
  let replies = 0;
  const deliver: OnTheWay = (message) => {
    if (
      typeof message === 'object' &&
      message !== null &&
      'result' in message &&
      typeof message.result === 'object' &&
      message.result !== null &&
      'txId' in message.result &&
      typeof message.result.txId === 'string'
    ) {
      replies += 1;
      if (replies === 1) return [];
    }
    return [message];
  };
  return {
    tampering: { toTab: deliver, betweenTabs: deliver },
    replies: () => replies,
  };
}
