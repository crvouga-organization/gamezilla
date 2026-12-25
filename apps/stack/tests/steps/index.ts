import '@product/app-shell-harness/game-journey.steps';
import '@product/app-shell-harness/pong-journey.steps';
import '@product/app-shell-harness/quoridor-journey.steps';
import '@product/app-shell-harness/pong-journey.steps';

if (process.env['SPEC_WORLD'] !== 'live') await import('./developer-world');

import '@product/app-shell-harness/journeys.steps';
import '@product/app-shell-harness/game-session-journey.steps';
import '@product/app-shell-harness/multiplayer-journey.steps';
import './live-index';
