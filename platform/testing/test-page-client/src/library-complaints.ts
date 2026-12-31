// @io-wall-ok dynamic

import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { type DiagnosticEvent, OBSERVE } from 'solid-js';

const COMPONENT_LIBRARY = Symbol.for('ui-sdk.devtools@1');

class LibraryComplaint extends Error {
  override readonly name = 'LibraryComplaint';
}

const ADVICE_WHILE_RECORDING: ReadonlySet<string> = new Set([
  'EFFECT_WRITES_OWN_SOURCE',
  'EFFECT_RELAY_TEAR',
  'IMMUTABLE_UPDATE_IN_STORE',
  'UNSTABLE_LIST_IDENTITY',
  'UNTRACKED_ASYNC_HANDLER',
]);

type ComponentWarning = {
  readonly type: string;
  readonly message?: string;
  readonly component?: string | undefined;
};

const PLUMBING =
  /^(?:computed|effect|value|children|<(?:Provider|provider|Anonymous|Show|Errored)>)$/u;

const NEAREST_OWNERS = 6;

export function placeOf({
  loc,
  ownerName,
  ownerPath = [],
}: DiagnosticEvent): string {
  const owners = ownerPath
    .filter((owner) => !PLUMBING.test(owner))
    .slice(-NEAREST_OWNERS);
  const place = loc ?? (owners.length > 0 ? owners.join(' > ') : ownerName);
  return place === undefined ? '' : ` in ${place}`;
}

export function isComplaint({ code, severity }: DiagnosticEvent): boolean {
  return severity !== 'info' && !ADVICE_WHILE_RECORDING.has(code);
}

const SAID_BY_SOLID = /^\[[A-Z_]+\] /u;

type Print = (...words: unknown[]) => void;

function exceptSolid(print: Print): Print {
  return (...words) => {
    const [text] = words;
    if (typeof text !== 'string' || !SAID_BY_SOLID.test(text)) print(...words);
  };
}

function keepSolidOffTheConsole(): () => void {
  const { warn, error } = console;
  console.warn = exceptSolid(warn);
  console.error = exceptSolid(error);
  return () => {
    console.warn = warn;
    console.error = error;
  };
}

function listenToSolid(hear: (error: unknown) => void): () => void {
  if (!OBSERVE) return () => undefined;
  return OBSERVE.diagnostics.subscribe((event) => {
    if (!isComplaint(event)) return;
    hear(
      new LibraryComplaint(`Solid reports ${event.message}${placeOf(event)}`)
    );
  });
}

function listenToComponents(hear: (error: unknown) => void): () => void {
  const earlier: unknown = Reflect.get(globalThis, COMPONENT_LIBRARY);
  Reflect.set(globalThis, COMPONENT_LIBRARY, {
    emit: ({ type, message = '', component = 'a part' }: ComponentWarning) => {
      if (type === 'warn')
        hear(new LibraryComplaint(`${component} reports: ${message}`));
    },
  });
  return () => {
    Reflect.set(globalThis, COMPONENT_LIBRARY, earlier);
  };
}

export const LIBRARY_COMPLAINTS: StrayErrors = {
  listen: (hear) => {
    const stops = [
      keepSolidOffTheConsole(),
      listenToSolid(hear),
      listenToComponents(hear),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  },
};
