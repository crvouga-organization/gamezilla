import { serveActorWorker } from '@platform/browser-client/actor-transport';

const number = (value: unknown): value is number => typeof value === 'number';

serveActorWorker(async (name) => {
  if (name === 'missing') throw new Error('Missing entry');
  if (name === 'silent') return () => {};
  const { actorEntry } = await import('@platform/actor-shared/actor');
  return actorEntry<number, number, number>({
    name: 'counter',
    input: number,
    output: number,
    event: number,
    create() {
      let total = 0;
      return (value, { emit }) => {
        emit(total);
        total += value;
        return total;
      };
    },
  });
});
