import { describe } from 'bun:test';
import { runModelChecks } from './model-checks';

describe('every state of a game session', () => {
  runModelChecks('exhaustive');
});
