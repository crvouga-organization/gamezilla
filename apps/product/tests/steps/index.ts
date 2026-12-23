import '@product/runtime-harness/game-journey.steps';
import '@product/runtime-harness/pong-journey.steps';
import '@product/runtime-harness/quoridor-journey.steps';
import '@product/runtime-harness/pong-journey.steps';

if (process.env['SPEC_WORLD'] !== 'live') await import('./developer-world');

import '@product/runtime-harness/journeys.steps';
import '@product/runtime-harness/game-session-journey.steps';
import '@product/runtime-harness/multiplayer-journey.steps';
import './live-index';
