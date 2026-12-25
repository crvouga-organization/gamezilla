import type { HeldTopicProgram } from '@platform/sync-engine-client/held-topic-program';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import { canSubscribeToTopic } from '@product/app-module-shared/sync';

export function appHeldTopicProgram(
  app: ComposedSubs,
  module: string | undefined,
  canSubscribe: typeof canSubscribeToTopic | undefined
): HeldTopicProgram | undefined {
  if (
    !module ||
    !('sqliteTopicMap' in app) ||
    app.sqliteTopicMap !== app.topicMap
  )
    return;
  return { module, filter: canSubscribe === canSubscribeToTopic };
}
