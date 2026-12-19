import {
  type DeclaredHandler,
  defineNotificationRoute,
  type NotificationReading,
  type NotificationReceipt,
} from '@pkgs/notification-adapter-shared-ts/notification-route';
import {
  type RewardCompletionEvent,
  rewardConfiguration,
  verifiedCompletion,
} from './admob-verification';

export type RewardCallbackDeps = {
  readonly loadKeys: () => Promise<Map<string, string>>;
  readonly reconcile: (event: RewardCompletionEvent) => Promise<void>;
};

async function readRewardCallback(
  deps: RewardCallbackDeps,
  receipt: NotificationReceipt
): Promise<NotificationReading<RewardCompletionEvent>> {
  const cfg = await rewardConfiguration();
  const query = new URL(receipt.request.url).search.slice(1);
  const event = await verifiedCompletion(
    query,
    [cfg.android, cfg.ios],
    deps.loadKeys
  );
  if (event === null) {
    return {
      kind: 'reply',
      reply: { status: 403, body: { error: 'Invalid callback signature' } },
    };
  }
  return { kind: 'hint', hint: event };
}

export function createRewardCallbackHandler(
  deps: RewardCallbackDeps
): DeclaredHandler {
  return defineNotificationRoute({
    name: 'google admob reward callback',
    source: {
      kind: 'push-only',
      authority: 'google-admob-ssv',
      gap: 'AdMob server-side verification is push-only; Google offers no per-ticket lookup API, so missed callbacks cannot be re-fetched',
    },
    read: (receipt) => readRewardCallback(deps, receipt),
    reconcile: deps.reconcile,
    reply: () => ({ status: 200, body: { received: true } }),
  });
}
