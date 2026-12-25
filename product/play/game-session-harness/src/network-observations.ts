import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { Delivery } from './delivery-actions';
import type { NetworkSurface } from './live-network-system';
import { decode, type RaceState } from './network-race';

export function networkObservation(s: NetworkSurface) {
  return {
    positions: [...s.positions.values()],
    distances: [...s.distances.values()],
    authority: GameSessionsAttr.from(s.kit.server.getCommittedState()).current
      ?.fen,
    errors: s.errors,
    stale: [...s.stale.values()],
  };
}

type Observation = ReturnType<typeof networkObservation>;

function checkViews({
  errors,
  positions,
  stale,
  authority,
  distances,
}: Observation) {
  if (errors.length > 0)
    throw new BrokenContract('race clients failed', errors.join(', '));
  if (
    positions.length !== 3 ||
    stale.length !== 3 ||
    stale.some(Boolean) ||
    positions.some((position) => position !== authority)
  )
    throw new BrokenContract(
      'the viewers did not reach the authoritative race',
      JSON.stringify({ positions, authority, stale })
    );
  for (const history of distances)
    for (const [index, distance] of history.entries())
      if (
        index > 0 &&
        distance < present(history[index - 1], 'earlier distance')
      )
        throw new BrokenContract(
          'displayed progress went backwards',
          JSON.stringify(history)
        );
}

function assertNetworkConvergence(
  recovered: Observation,
  validInput: (input: string) => boolean = (input) =>
    /:(white|black):\d+:(4|7)$/.test(input),
  steered = true
) {
  checkViews(recovered);
  const { authority } = recovered;
  const state = present(
    decode(present(authority, 'the authoritative race')),
    'a valid race'
  );
  if (
    state.distance <= 0 ||
    (steered && state.inputs.length === 0) ||
    !state.inputs.every(validInput)
  )
    throw new BrokenContract(
      'progress does not match the controls sent',
      JSON.stringify(state)
    );
  const identities = state.inputs.map((input) =>
    input.split(':').slice(1, 3).join(':')
  );
  if (new Set(identities).size !== identities.length)
    throw new BrokenContract(
      'a control was applied more than once',
      JSON.stringify(state.inputs)
    );
  return state;
}

function checkBacklog(recovered: Observation, s: Delivery, base: number) {
  const state = assertNetworkConvergence(recovered, (input) => {
    const [, side, , value] = input.split(':');
    const start = side === 'white' ? base : base + 3;
    return (
      (side === 'white' || side === 'black') &&
      Number(value) >= start &&
      Number(value) < start + 3
    );
  });
  if (
    !state.inputs
      .findLast((value) => value.includes(':white:'))
      ?.endsWith(':' + String(base + 2)) ||
    !state.inputs
      .findLast((value) => value.includes(':black:'))
      ?.endsWith(':' + String(base + 5)) ||
    s.session.network.held().length !== 0 ||
    s.session.network.inFlight() !== 0
  )
    throw new BrokenContract(
      'the final controls were not delivered',
      JSON.stringify(state)
    );
}

function checkRestart(recovered: Observation, prior: RaceState) {
  const position = present(recovered.authority, 'recovered race');
  const state = present(decode(position), 'valid race');
  if (
    prior.inputs.length === 0 ||
    recovered.errors.length !== 0 ||
    recovered.positions.length !== 3 ||
    recovered.positions.some((shown) => shown !== position) ||
    prior.inputs.some((input, index) => state.inputs[index] !== input) ||
    state.distance <= prior.distance ||
    state.inputs.some((input) => input.endsWith(':99')) ||
    !state.inputs.some((input) => input.endsWith(':7')) ||
    !state.inputs.some((input) => input.endsWith(':10'))
  )
    throw new BrokenContract(
      'the restarted authority lost gameplay or accepted an old control',
      JSON.stringify({ prior, recovered })
    );
}

export async function checkDelivery(s: Delivery, steered: boolean) {
  const { backlog, prior, replies, pending } = s.samples;
  const recovered = networkObservation(s);
  if (backlog !== undefined) checkBacklog(recovered, s, backlog.base);
  else if (prior !== undefined) {
    assert.ok(
      s.samples.epochAdvanced === true,
      'a restart must advance the epoch'
    );
    assert.ok(s.samples.resumedControls === true, 'both players sent controls');
    checkRestart(recovered, prior);
  } else assertNetworkConvergence(recovered, undefined, steered);
  if (
    replies.some(
      (reply, index) => reply.snapshots !== index + 1 || !reply.private
    ) ||
    (pending !== undefined && pending !== 0)
  )
    throw new BrokenContract(
      'a snapshot retry must reply once and only to its requester',
      JSON.stringify({ replies, pending })
    );
  const violation = await s.kit.checkInvariants();
  if (violation !== null)
    throw new BrokenContract(
      'the room broke an invariant',
      JSON.stringify(violation)
    );
}
