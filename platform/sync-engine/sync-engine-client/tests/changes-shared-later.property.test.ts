import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { LAST_MARK, MARK_WAITS_MS } from './tally';
import { openTallyPhone, type TallyPhone } from './tally-phone';

type Made = { readonly id: string; readonly points: readonly number[] };

type Happening = {
  readonly label: string;
  readonly happen: (phone: TallyPhone) => Promise<Made | null>;
};

const points = fc.integer({ min: 1, max: LAST_MARK });

function changing<T>(
  label: string,
  drawn: fc.Arbitrary<T>,
  change: (phone: TallyPhone, value: T) => Promise<Made | null>
): fc.Arbitrary<Happening> {
  return drawn.map((value) => ({
    label: `${label} ${String(value)}`,
    happen: (phone) => change(phone, value),
  }));
}

function around<T>(
  label: string,
  drawn: fc.Arbitrary<T>,
  happen: (phone: TallyPhone, value: T) => Promise<void> | void
): fc.Arbitrary<Happening> {
  return changing(label, drawn, async (phone, value) => {
    await happen(phone, value);
    return null;
  });
}

const steps = changing('mark', points, async (phone, value) => ({
  id: await phone.mark(value),
  points: [value],
}));

const elsewhere = changing('elsewhere', points, async (phone, value) => ({
  id: await phone.mark(value, { after: 'start' }),
  points: [value],
}));

const others = changing('letter', fc.boolean(), async (phone, isLetter) => ({
  id: isLetter ? await phone.letter() : await phone.note(),
  points: [],
}));

const surroundings = [
  around('restart', fc.constant(''), (phone) => phone.restart()),
  around('broken', fc.boolean(), (phone, isBroken) =>
    phone.setLine(isBroken ? 'broken' : 'open')
  ),
  around('online', fc.boolean(), (phone, isOn) => phone.connect(isOn)),
  around('shown', fc.boolean(), (phone, isOn) => phone.show(isOn)),
];

const evenings: fc.Arbitrary<readonly Happening[]> = fc.array(
  fc.oneof(
    { weight: 8, arbitrary: steps },
    { weight: 1, arbitrary: elsewhere },
    { weight: 3, arbitrary: others },
    {
      weight: 3,
      arbitrary: around(
        'pass',
        fc.integer({ min: 1, max: 120_000 }),
        (phone, ms) => phone.pass(ms, 1_000)
      ),
    },
    { weight: 4, arbitrary: fc.oneof(...surroundings) }
  ),
  { minLength: 1, maxLength: 30 }
);

function assertSameWhenRepeated(phone: TallyPhone): void {
  const known = new Map<string, string>();
  for (const sent of phone.requests.flat()) {
    const text = JSON.stringify(sent);
    expect(known.get(sent.id) ?? text).toBe(text);
    known.set(sent.id, text);
  }
}

async function livedThrough(
  phone: TallyPhone,
  evening: readonly Happening[]
): Promise<readonly Made[]> {
  const made: Made[] = [];
  for (const { happen } of evening) {
    const change = await happen(phone);
    if (change !== null) made.push(change);
  }
  phone.setLine('open');
  await phone.connect(true);
  await phone.show(true);
  await phone.pass(MARK_WAITS_MS + 20_000, 1_000);
  return made;
}

test('every step arrives once and in order, whatever waits, breaks or restarts', async () => {
  await assertProperty(
    'shared later is shared once',
    fc.asyncProperty(evenings, async (evening) => {
      const phone = await openTallyPhone();
      try {
        const made = await livedThrough(phone, evening);
        const sent = new Map(
          phone.requests.flat().map((change) => [change.id, change])
        );
        expect([...sent.keys()]).toEqual([
          ...new Set(made.map(({ id }) => id)),
        ]);
        expect([...sent.values()].flatMap(({ args }) => args.marks)).toEqual(
          made.flatMap((change) => change.points)
        );
        assertSameWhenRepeated(phone);
      } finally {
        await phone.close();
      }
    }),
    { maxRuns: 60 }
  );
}, 60_000);
