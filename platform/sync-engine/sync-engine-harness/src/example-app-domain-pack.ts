import { checkAllClientsConverged } from './converge';
import type { HarnessDomainPack } from './harness-domain-pack';
import { exampleLocalSchema } from './local-schema';
import { createHarnessMembershipChannels } from './membership-channels';
import { exampleMutationRegistry, exampleQueryRegistry } from './registries';
import { exampleResultRunners } from './result-runners';
import { storageChange } from './storage-faults';
import { exampleDefaultEntryChannel, exampleTopicMap } from './topic-map';
import { NOTES_ALL_TOPIC } from './topics';

export const exampleDomainPack: HarnessDomainPack = {
  localSchema: exampleLocalSchema,
  mutationRegistry: exampleMutationRegistry,
  queryRegistry: exampleQueryRegistry,
  queryRunners: exampleResultRunners,
  sessionQuery: { name: 'notesAll', params: {} },
  checkAllInSync: checkAllClientsConverged,
  createPushChannels: createHarnessMembershipChannels,
  topicMap: exampleTopicMap,
  defaultEntryChannel: exampleDefaultEntryChannel,
  tamperDomainRow: storageChange(
    'notes',
    "body = 'harness-tampered'",
    "body IS NOT 'harness-tampered' AND id IN (SELECT id FROM notes WHERE deleted_at IS NULL LIMIT 1)"
  ),
  fuzzDropTopic: NOTES_ALL_TOPIC,
};
