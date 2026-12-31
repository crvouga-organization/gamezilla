import { expect, test } from 'bun:test';
import { traceVariants } from '@platform/quint-shared/registry';
import { useQuintHarness } from '@product/test-world-harness/quint-world';

const model = {
  model: 'room',
  specUri: 'specs/room.qnt',
  parameters: ['online'],
};

async function unexpectedOpen(): Promise<never> {
  throw new Error('discovering variants should not open a device');
}

test('model variants belong to the active harness and can exclude an unsupported model', () => {
  const online = {
    id: 'connected',
    label: 'Connected',
    parameters: { online: true },
  };
  useQuintHarness(unexpectedOpen, (input) =>
    input.parameters?.includes('online') ? [online] : []
  );
  expect(traceVariants(model)).toEqual([online]);
  expect(traceVariants({ ...model, parameters: [] })).toEqual([]);
  useQuintHarness(unexpectedOpen);
  expect(traceVariants(model)).toBeNull();
});
