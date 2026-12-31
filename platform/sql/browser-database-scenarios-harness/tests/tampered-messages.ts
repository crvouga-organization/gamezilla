import type { OnTheWay } from '@platform/browser-model-harness/messages';

export type Message = Readonly<Record<string, unknown>>;

function isMessage(value: unknown): value is Message {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function partOf(message: Message, name: string): Message {
  const part = message[name];
  return isMessage(part) ? part : {};
}

export function whenever(
  isMeant: (message: Message) => boolean,
  change: (message: Message) => readonly unknown[]
): OnTheWay {
  return (data) => (isMessage(data) && isMeant(data) ? change(data) : [data]);
}

export function onlyTheFirst(isMeant: (message: Message) => boolean): OnTheWay {
  let hasPassed = false;
  return whenever(isMeant, (message) => {
    if (hasPassed) return [];
    hasPassed = true;
    return [message];
  });
}

export const asks =
  (op: string) =>
  (message: Message): boolean =>
    message['op'] === op;

export const saysChanged = ({ type }: Message): boolean =>
  type === 'db-changed';

function valuesOf(wire: Message): readonly unknown[] {
  return Array.isArray(wire['values']) ? wire['values'] : [];
}

const isInsert = (wire: Message): boolean =>
  String(wire['sql']).startsWith('INSERT');

export const savesPart =
  (part: number) =>
  (message: Message): boolean => {
    const wire = partOf(message, 'args');
    return isInsert(wire) && valuesOf(wire)[1] === part;
  };

export const savesWhatItSaw = (message: Message): boolean => {
  const wire = partOf(message, 'args');
  return isInsert(wire) && typeof valuesOf(wire)[2] === 'number';
};

export const runsStatement =
  (statement: string) =>
  (message: Message): boolean =>
    partOf(message, 'args')['sql'] === statement;

export function withStatement(message: Message, statement: string): Message {
  return { ...message, args: { sql: statement, values: [] } };
}

const asksForWork = (message: Message): boolean =>
  asks('run')(message) || asks('beginTx')(message);

export function inPairs(): OnTheWay {
  const waiting: unknown[] = [];
  return (data) => {
    if (!isMessage(data)) return [data];
    if (asks('heartbeat')(data)) return [...waiting.splice(0), data];
    if (!asksForWork(data)) return [data];
    if (waiting.length > 0) return [data, ...waiting.splice(0)];
    waiting.push(data);
    return [];
  };
}

export function withOlderAnswers(): OnTheWay {
  const answers: (readonly unknown[])[] = [];
  return (data) => {
    if (!isMessage(data) || !Array.isArray(data['result'])) return [data];
    answers.push(data['result']);
    const older = answers.length > 1 ? answers.shift() : answers[0];
    return [{ ...data, result: older }];
  };
}
