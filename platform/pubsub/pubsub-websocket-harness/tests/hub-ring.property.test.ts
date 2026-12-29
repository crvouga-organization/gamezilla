import { afterAll, beforeAll, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { createPhones, openTown, type Phone, type Trip } from './hub-town';

const phones = createPhones();
beforeAll(phones.layOut);
afterAll(phones.clearAway);

const PEOPLE = 12;

const step = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant('connect'),
      person: fc.nat(PEOPLE - 1),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('tell'),
      person: fc.nat(PEOPLE - 1),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('tellAll'),
      person: fc.nat(PEOPLE - 1),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('newServer'),
      person: fc.nat(PEOPLE - 1),
    }),
  }
);

const trip = fc.record({
  turns: fc.nat(6),
  isLost: fc.oneof(
    { weight: 11, arbitrary: fc.constant(false) },
    { weight: 1, arbitrary: fc.constant(true) }
  ),
});

const plan = fc.record({
  trips: fc.array(trip, { minLength: 1, maxLength: 60 }),
  rounds: fc.array(
    fc.record({
      steps: fc.array(fc.tuple(step, fc.nat(2)), {
        minLength: 1,
        maxLength: 10,
      }),
      sleepsAfter: fc.boolean(),
    }),
    { minLength: 1, maxLength: 12 }
  ),
});

type Listener = {
  readonly person: number;
  readonly phone: Phone;
  readonly since: number;
};

test('whoever stays connected hears all their news exactly once, however the hubs split meanwhile', async () => {
  await assertProperty(
    'hub-ring',
    fc.asyncProperty(plan, async ({ rounds, trips }) => {
      let taken = 0;
      const travel = async (): Promise<Trip> => {
        const next = trips[taken++ % trips.length];
        for (let turn = 0; turn < (next?.turns ?? 0); turn += 1)
          await Promise.resolve();
        return next?.isLost === true ? 'lost' : 'arrives';
      };
      const town = openTown(2, travel);
      const servers = [town.server(), town.server(), town.server()];
      const listeners: Listener[] = [];
      const news: { readonly for: number | null; isTold: boolean }[] = [];
      const run = async ([{ kind, person }, by]: readonly [
        { readonly kind: string; readonly person: number },
        number,
      ]) => {
        const server = servers[by] ?? town.server();
        if (kind === 'newServer') {
          servers[by] = town.server();
          return;
        }
        if (kind === 'connect') {
          const phone = await server.connect(String(person), 'system:news');
          if (phone !== null)
            listeners.push({ person, phone, since: news.length });
          return;
        }
        const id = news.length;
        const item = { for: kind === 'tell' ? person : null, isTold: false };
        news.push(item);
        const topic =
          kind === 'tell' ? `user:${String(person)}` : 'system:news';
        item.isTold = await server.publish(topic, id).then(
          () => true,
          () => false
        );
      };
      for (const { sleepsAfter, steps } of rounds) {
        await Promise.all(steps.map(run));
        if (sleepsAfter) town.sleep();
      }
      for (const { person, phone, since } of listeners) {
        const heard = phone.heard.map(Number);
        expect(new Set(heard).size).toBe(heard.length);
        if (!phone.isOpen) continue;
        const due = news.flatMap((one, id) =>
          one.isTold && id >= since && (one.for === null || one.for === person)
            ? [id]
            : []
        );
        expect(due.filter((id) => !heard.includes(id))).toEqual([]);
      }
    }),
    { numRuns: 400 }
  );
}, 60_000);
