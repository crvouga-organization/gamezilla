import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  initialPongState,
  type PongInput,
  type PongState,
  parsePongInput,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

function startingCourt(config: ReturnType<typeof pongConfig>): PongState {
  return {
    ...initialPongState(config, () => 0),
    phase: 'playing',
    countdown: 0,
    ball: { x: 90, y: 360, vx: -480, vy: 0 },
  };
}

function journeyControls(
  isStale: () => boolean,
  advance: (input?: PongInput) => void
): GameSimulationControls {
  return {
    sides: ['white'],
    paused: false,
    get stale() {
      return isStale();
    },
    onInput: (_side, value) => {
      const input = parsePongInput(value);
      if (!input) throw new Error('Invalid Pong input');
      advance(input);
    },
    onRelease: () => advance({ kind: 'direction', direction: 0 }),
  };
}

export function PongJourney(props: {
  children: (
    position: () => string,
    controls: GameSimulationControls
  ) => JSX.Element;
}): JSX.Element {
  const config = pongConfig({ targetScore: 3 });
  const step = createPongStep(config);
  let court = startingCourt(config);
  const [state, setState] = createSignal(court);
  const [stale, setStale] = createSignal(false);
  let tick = 0;
  const advance = (input?: PongInput) => {
    if (stale()) return;
    tick += 1;
    court = step(
      court,
      input ? [{ tick, sequence: tick, playerId: 'left', value: input }] : [],
      {
        tick,
        deltaMs: 1000 / config.tickRate,
        elapsedMs: (tick * 1000) / config.tickRate,
        random: () => 0,
      }
    );
    setState(court);
  };
  return (
    <Section purpose="process">
      <Section purpose="workspace">
        {props.children(
          () => pongPositionCodec.encode(state()),
          journeyControls(stale, advance)
        )}
      </Section>
      <Narrative purpose="body" testId="pong-journey-returns">
        {state().feedback.paddles} returns
      </Narrative>
      <Narrative purpose="body" testId="pong-journey-points">
        {state().feedback.points} points
      </Narrative>
      <Action
        purpose="alternative"
        run={() => {
          for (let i = 0; i < 180; i++) advance();
        }}
        label="Advance three seconds"
      />
      <Action
        purpose="alternative"
        run={() => setStale(!stale())}
        label={stale() ? 'Restore connection' : 'Disconnect'}
      />
    </Section>
  );
}
