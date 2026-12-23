import { defineNotificationRoute } from '@pkgs/notification-adapter-shared-ts/notification-route';
import { type createKeyReader, verifiedCompletion } from './admob';

type Event = { ticket: string; tid: string };
export function admobNotification(
  configuration: () => Promise<{ android: string; ios: string }>,
  keys: ReturnType<typeof createKeyReader>,
  reconcile: (event: Event) => Promise<void>
) {
  return defineNotificationRoute<Event, undefined>({
    name: 'AdMob rewarded completion',
    source: {
      kind: 'push-only',
      authority: 'Google AdMob',
      gap: 'A lost signed completion cannot be recovered from a client report. The same ticket can be retried until midnight UTC.',
    },
    async read({ request }) {
      const cfg = await configuration();
      const event = await verifiedCompletion(
        new URL(request.url).search.slice(1),
        [cfg.android, cfg.ios],
        keys
      );
      return event
        ? { kind: 'hint', hint: event }
        : {
            kind: 'reply',
            reply: { status: 403, body: { error: 'Invalid reward receipt' } },
          };
    },
    reconcile: async (event) => {
      await reconcile(event);
      return undefined;
    },
    reply: () => ({ status: 200, body: { received: true } }),
  });
}
