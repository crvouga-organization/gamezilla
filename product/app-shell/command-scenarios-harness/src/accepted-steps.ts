import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import {
  DEVICE_NAMES,
  MEMBERS,
  READERS,
} from '@product/command-contents-harness/people';
import { PRIVATE_COMMANDS } from './actions';
import { COMMANDS, commandNamed } from './commands';
import { exampleFrom, isWellFormed } from './recipes';
import { isFieldChange } from './world';

const isDevice = (name: JsonValue | undefined): boolean =>
  DEVICE_NAMES.some((known) => known === name);

const isCount = (value: JsonValue | undefined): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function isUsual(name: string, recipe: JsonValue): boolean {
  return (
    isWellFormed(recipe) && commandNamed(name).isValid(exampleFrom(recipe))
  );
}

type Accepts = (args: ScenarioStep['args']) => boolean;

const isPerson: Accepts = ([name]) => MEMBERS.some((person) => person === name);
const isDeviceNamed: Accepts = ([name]) => isDevice(name);
const isPlace: Accepts = ([at]) => isCount(at) && at !== 0;
const isPrivateRequest: Accepts = ([person = null, command, ageMs]) =>
  isPerson([person]) &&
  PRIVATE_COMMANDS.some((name) => name === command) &&
  Number.isInteger(ageMs);

const isModifiedRequest: Accepts = ([device, name, recipe = null]) =>
  isDevice(device) &&
  typeof name === 'string' &&
  COMMANDS.has(name) &&
  isWellFormed(recipe);

const ACCEPTS: ReadonlyMap<string, Accepts> = new Map([
  ['modifiedClientSends', isModifiedRequest],
  [
    'sendsChangedFields',
    (args) => isModifiedRequest(args) && isFieldChange(args[3]),
  ],
  ['goesOffline', isDeviceNamed],
  ['comesBack', isDeviceNamed],
  ['opensTheApp', ([name]) => READERS.some((reader) => reader === name)],
  ['signsInAgain', isPerson],
  ['nextAnswerIsLost', (args) => args.length === 0 || isPlace(args)],
  ['nextCommitIsRefused', (args) => args.length === 0 || isPlace(args)],
  ['nextStatementMeetsDeadlock', isPlace],
  [
    'nextWorkerStops',
    (args) =>
      (args.length === 1 && args[0] === 'retry') ||
      (isPlace(args) &&
        (args.length === 1 ||
          (args.length === 2 && args[1] === 'after-commit'))),
  ],
  ['backgroundRoundStops', isPlace],
  ['arrivesAgain', ([index]) => isCount(index)],
  ['asksAfterSigningIn', isPrivateRequest],
  ['asksWithASignInFromTheFuture', isPrivateRequest],
]);

export function acceptsStep({ action, args }: ScenarioStep): boolean {
  const [device, recipe = null] = args;
  if (COMMANDS.has(action)) return isDevice(device) && isUsual(action, recipe);
  return ACCEPTS.get(action)?.(args) ?? true;
}
