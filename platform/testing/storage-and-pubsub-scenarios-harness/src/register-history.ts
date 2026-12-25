export type Write = {
  readonly by: string;
  readonly value: string | null;
  readonly begun: number;
  effective: number;
  acknowledged: number;
  isRefused: boolean;
};

export type Registers = {
  readonly writes: Map<string, Write[]>;
  turn: number;
};

export type Breach = {
  readonly kind: 'unknown' | 'refused' | 'outdated';
  readonly evidence: string;
};

export type Interval = {
  readonly key: string;
  readonly since: number;
  readonly until: number;
  readonly knowsOnly?: string;
};

export type Reading = Interval & { readonly value: string | null };
type Sighting = Interval & { readonly isThere: boolean };

const NOT_KNOWN = Number.POSITIVE_INFINITY;

export function openRegisters(): Registers {
  return { writes: new Map(), turn: 0 };
}

export function nextTurn(registers: Registers): number {
  registers.turn += 1;
  return registers.turn;
}

function writesTo({ writes }: Registers, key: string): Write[] {
  const known = writes.get(key);
  if (known !== undefined) return known;
  const untouched: Write[] = [
    {
      by: 'nobody',
      value: null,
      begun: 0,
      effective: 0,
      acknowledged: 0,
      isRefused: false,
    },
  ];
  writes.set(key, untouched);
  return untouched;
}

export function beginWrite(
  registers: Registers,
  key: string,
  what: Pick<Write, 'by' | 'value'>
): Write {
  const write = {
    ...what,
    begun: nextTurn(registers),
    effective: NOT_KNOWN,
    acknowledged: NOT_KNOWN,
    isRefused: false,
  };
  writesTo(registers, key).push(write);
  return write;
}

export function acknowledge(registers: Registers, write: Write): void {
  write.acknowledged = nextTurn(registers);
  write.effective = Math.min(write.effective, write.acknowledged);
}

function isOutdated(
  write: Write,
  all: readonly Write[],
  { since, knowsOnly }: Interval
): boolean {
  return all.some(
    ({ by, begun, effective, acknowledged, isRefused }) =>
      !isRefused &&
      write.effective < begun &&
      (knowsOnly === undefined
        ? effective < since
        : by === knowsOnly && acknowledged < since)
  );
}

function judge(
  registers: Registers,
  when: Interval,
  answer: { readonly text: string; readonly fits: (write: Write) => boolean }
): Breach | null {
  const all = writesTo(registers, when.key);
  const evidence = (why: string): string =>
    `${when.key} answered ${answer.text}, ${why}`;
  const authors = all.filter(answer.fits);
  if (authors.length === 0)
    return { kind: 'unknown', evidence: evidence('which nobody wrote') };
  const accepted = authors.filter(
    ({ isRefused, begun }) => !isRefused && begun <= when.until
  );
  if (accepted.length === 0)
    return { kind: 'refused', evidence: evidence('which was refused') };
  const current = accepted.filter((write) => !isOutdated(write, all, when));
  if (current.length === 0)
    return {
      kind: 'outdated',
      evidence: evidence('although a later write was acknowledged before'),
    };
  const [only] = current;
  if (only !== undefined && current.length === 1)
    only.effective = Math.min(only.effective, when.until);
  return null;
}

export function judgeReading(
  registers: Registers,
  { value, ...when }: Reading
): Breach | null {
  return judge(registers, when, {
    text: value ?? 'nothing',
    fits: (write) => write.value === value,
  });
}

export function judgeSighting(
  registers: Registers,
  { isThere, ...when }: Sighting
): Breach | null {
  return judge(registers, when, {
    text: isThere ? 'that it is there' : 'that it is not there',
    fits: (write) => (write.value !== null) === isThere,
  });
}
