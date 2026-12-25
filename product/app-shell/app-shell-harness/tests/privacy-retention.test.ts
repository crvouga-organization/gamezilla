import { expect, test } from 'bun:test';
import { fixtureRecovery } from '@product/app-shell-harness/privacy-retention';

test('simultaneous privacy fixtures only restore their own separately held receipt', async () => {
  const first = { generation: 'first' };
  const second = { generation: 'second' };
  const recovered: string[] = [];
  const checkpoint = fixtureRecovery((f: typeof first) => ({
    async save() {
      if (!f.generation) throw new Error('publication failed');
      return f.generation;
    },
    async recover(key, ...pin) {
      if (key !== 'before-trouble' || pin[0] !== f.generation)
        throw new Error('wrong checkpoint');
      recovered.push(f.generation);
    },
  }));
  await checkpoint.save(first);
  await expect(checkpoint.restore(second)).rejects.toThrow(
    'Missing recovery receipt'
  );
  await checkpoint.save(second);
  await checkpoint.restore(first);
  await checkpoint.restore(second);
  first.generation = '';
  await expect(checkpoint.save(first)).rejects.toThrow('publication failed');
  await expect(checkpoint.restore(first)).rejects.toThrow(
    'Missing recovery receipt'
  );
  await checkpoint.restore(second);
  expect(recovered).toEqual(['first', 'second', 'second']);
});
