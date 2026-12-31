import type { MigrationDirective, MigrationPhase } from './types';

const PREFIX = '-- db-migrations:';

const PHASES: readonly MigrationPhase[] = [
  'expand',
  'contract',
  'data',
  'mixed',
  'unknown',
];

type DirectiveState = {
  transactional: boolean;
  phase: MigrationPhase | undefined;
  nolint: string[];
  description: string | undefined;
};

function applyTransactional(state: DirectiveState, value: string): void {
  if (value !== 'true' && value !== 'false') {
    throw new Error(
      `db-migrations: transactional must be true or false, got '${value}'`
    );
  }
  state.transactional = value === 'true';
}

function applyPhase(state: DirectiveState, value: string): void {
  const phase = PHASES.find((candidate) => candidate === value);
  if (phase === undefined)
    throw new Error(`db-migrations: unknown phase '${value}'`);
  state.phase = phase;
}

function applyNolint(state: DirectiveState, value: string): void {
  for (const code of value.split(',')) {
    const trimmed = code.trim();
    if (trimmed === '') continue;
    if (!/^[A-Z]{2}\d{3}$/.test(trimmed)) {
      throw new Error(`db-migrations: invalid nolint code '${trimmed}'`);
    }
    if (!state.nolint.includes(trimmed)) state.nolint.push(trimmed);
  }
}

function applyDirective(state: DirectiveState, key: string, value: string): void {
  switch (key) {
    case 'transactional':
      applyTransactional(state, value);
      break;
    case 'phase':
      applyPhase(state, value);
      break;
    case 'nolint':
      applyNolint(state, value);
      break;
    case 'description':
      if (value === '')
        throw new Error('db-migrations: description must not be empty');
      state.description = value;
      break;
    default:
      throw new Error(`db-migrations: unknown directive '${key}'`);
  }
}

export function parseDirectives(contents: string): MigrationDirective {
  const state: DirectiveState = {
    transactional: true,
    phase: undefined,
    nolint: [],
    description: undefined,
  };
  for (const rawLine of contents.split('\n')) {
    const line = rawLine.trim();
    if (line === '') continue;
    if (!line.startsWith('--')) break;
    if (!line.startsWith(PREFIX)) continue;
    const body = line.slice(PREFIX.length).trim();
    const space = body.indexOf(' ');
    if (space < 0)
      throw new Error(`db-migrations: malformed directive: ${line}`);
    applyDirective(state, body.slice(0, space), body.slice(space + 1).trim());
  }
  return {
    transactional: state.transactional,
    nolint: state.nolint,
    ...(state.phase !== undefined ? { phase: state.phase } : {}),
    ...(state.description !== undefined
      ? { description: state.description }
      : {}),
  };
}
