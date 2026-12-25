import {
  type ActorDefinition,
  type ActorRef,
  openActor,
} from '@platform/actor-shared/actor';
import { frameSchema } from '@product/sokoban-mechanics-shared/relay-frame';
import {
  readDepot,
  relayIssue,
  solveRelay,
} from '@product/sokoban-shared/relay-rules';

type Solution = ReturnType<typeof solveRelay>;
export const relaySolver: ActorDefinition<readonly string[], Solution> = {
  name: 'sokoban-relay',
  input: (rows): rows is readonly string[] =>
    Array.isArray(rows) &&
    rows.length <= 20 &&
    rows.every((row) => typeof row === 'string') &&
    relayIssue(rows) === null,
  output: (result): result is Solution =>
    result === 'limit' ||
    result === 'impossible' ||
    (Array.isArray(result) &&
      result.length > 0 &&
      result.length <= 12001 &&
      result.every((frame) => frameSchema.safeParse(frame).success)),
  create: () => (rows) => solveRelay(readDepot(rows)),
};

export function requestRelaySolution(
  rows: readonly string[],
  publish: (result: Solution | 'failed') => void
) {
  let actor: ActorRef<readonly string[], Solution>;
  try {
    actor = openActor(relaySolver);
  } catch {
    publish('failed');
    return () => undefined;
  }
  let active = true;
  const finish = (result: Solution | 'failed') => {
    actor.stop();
    if (active) publish(result);
  };
  void actor.ask([...rows]).then(finish, () => finish('failed'));
  return () => {
    active = false;
    actor.stop();
  };
}
