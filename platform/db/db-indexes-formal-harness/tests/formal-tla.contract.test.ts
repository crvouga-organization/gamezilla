import { describe } from 'bun:test';
import { runModelChecks } from './model-checks';

describe('every state of index reconciliation', () => {
  runModelChecks('all');
});
