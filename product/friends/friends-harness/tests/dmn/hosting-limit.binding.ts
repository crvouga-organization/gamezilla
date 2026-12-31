import { bindDecisions } from '@platform/dmn-shared/registry';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { hostingLimitApplicationLayer } from '@product/permissions-harness/application';
import { clientGatingLayer } from '@product/permissions-harness/client';
import type { ReasonWords } from '@product/permissions-shared/reasons';
import { HOSTING_LIMIT_REASONS } from '@product/permissions-shared/reasons';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { seedOpenSpaces } from '@product/spaces-harness/space-decision-world';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';

const ANOTHER = { spaceId: 'another-space' };

const hostAnother = replayOperation(startSpaceMutation, () => ANOTHER);

function reasonWording(code: string, words: ReasonWords): string {
  const entry = Object.entries(words).find(([word]) => word === code);
  return entry?.[1] ?? `unmapped: ${code}`;
}

function refusedWith(code: string, words: ReasonWords) {
  return { answer: 'no', reason: reasonWording(code, words) };
}

function createOnDevice() {
  const client = useMutationClient();
  return async () => {
    const result = await client.mutate(startSpaceMutation, ANOTHER);
    if (result.ok) return { answer: 'yes', reason: 'none' };
    return refusedWith(result.failures[0]?.code ?? '', HOSTING_LIMIT_REASONS);
  };
}

bindDecisions({
  spec: 'hosting-limit',
  layers: {
    'application decision': hostingLimitApplicationLayer(),
    'server enforcement': serverEnforcementLayer({
      tables: SPACE_TABLES,
      reasons: HOSTING_LIMIT_REASONS,
      seed: seedOpenSpaces,
      operationFor: () => hostAnother,
    }),
    'client gating': clientGatingLayer({
      tables: SPACE_TABLES,
      observes: ['answer', 'reason'],
      seed: seedOpenSpaces,
      mutations: {
        [startSpaceMutation.name]: startSpaceMutation,
      },
      probe: createOnDevice,
    }),
  },
});
