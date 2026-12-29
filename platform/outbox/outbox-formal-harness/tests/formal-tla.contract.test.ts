import { describe } from 'bun:test';
import { runModelChecks } from './model-checks';

describe('every state of outbox delivery and drain rounds', () => {
  runModelChecks('exhaustive');
});
