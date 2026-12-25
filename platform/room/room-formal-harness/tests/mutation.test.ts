import { describe, expect, test } from 'bun:test';
import { type Mutant, runMutant } from '@platform/room-formal-harness/mutants';

const hardening = {
  package: '@platform/room-harness',
  file: 'room-authority-hardening.test.ts',
} as const;
const authority = {
  package: '@platform/room-harness',
  file: 'authority-connection.test.ts',
} as const;
const contract = {
  package: '@platform/room-harness',
  file: 'room-server.contract.test.ts',
} as const;
const adversarial = {
  package: '@platform/room-formal-harness',
  file: 'adversarial-dst.test.ts',
} as const;
const storage = {
  package: '@platform/room-formal-harness',
  file: 'storage-conformance.test.ts',
} as const;

const MUTANTS: readonly Mutant[] = [
  {
    id: 'accept-reserved-command-ids',
    package: '@platform/room-shared',
    file: 'wire.ts',
    search:
      '  if (envelope === null || !isClientCommandId(envelope.id)) return null;\n',
    replace: '  if (envelope === null) return null;\n',
    killedBy: hardening,
  },
  {
    id: 'accept-reserved-command-ids-adversarial',
    package: '@platform/room-shared',
    file: 'wire.ts',
    search:
      '  if (envelope === null || !isClientCommandId(envelope.id)) return null;\n',
    replace: '  if (envelope === null) return null;\n',
    killedBy: adversarial,
  },
  {
    id: 'register-reserved-identity',
    package: '@platform/room-server',
    file: 'room-server-connections.ts',
    search: '    !isReservedRoomIdentity(actor.id),',
    replace: '    true,',
    killedBy: hardening,
  },
  {
    id: 'keep-service-grant',
    package: '@platform/room-server',
    file: 'room-server.ts',
    search: 'withoutServiceGrant(requested ?? NO_GRANTS)',
    replace: '(requested ?? NO_GRANTS)',
    killedBy: hardening,
  },
  {
    id: 'trust-frame-identity',
    package: '@platform/room-server',
    file: 'room-server.ts',
    search: '      identity === connection.actor.id,',
    replace: '      true,',
    killedBy: hardening,
  },
  {
    id: 'sync-reads-whole-log',
    package: '@platform/room-server',
    file: 'room-server-fanout.ts',
    search: '      args.fromSeq,\n      MAX_WELCOME_ENTRIES_PER_FRAME\n',
    replace: '      args.fromSeq\n',
    killedBy: hardening,
  },
  {
    id: 'dependent-writes-without-authority',
    package: '@platform/room-server',
    file: 'room-server-connections.ts',
    search: '  if (reason === null) return false;',
    replace: '  return false;',
    killedBy: authority,
  },
  {
    id: 'skip-command-dedup',
    package: '@platform/room-server',
    file: 'room-server-command.ts',
    search: "  if (prior !== null && conn.view.mode !== 'presence') {",
    replace: '  if (prior !== null && Boolean(0)) {',
    killedBy: contract,
  },
  {
    id: 'refuse-before-the-recorded-outcome',
    package: '@platform/room-server',
    file: 'room-server-command.ts',
    search:
      "  const prior = await args.storage.getDedupOutcome(args.topic, commandId);\n  if (args.connections.get(conn.id) !== conn) return;\n  if (prior !== null && conn.view.mode !== 'presence') {",
    replace:
      '  if (refuseConnectionCommand(conn, args.connections, commandId)) return;\n  const prior = await args.storage.getDedupOutcome(args.topic, commandId);\n  if (args.connections.get(conn.id) !== conn) return;\n  if (prior !== null) {',
    killedBy: hardening,
  },
  {
    id: 'storage-commits-over-a-refusal',
    package: '@platform/room-adapter-durable-object-shared',
    file: 'storage.ts',
    search: '    if (decided !== null)\n      throw new Error(',
    replace: '    if (Boolean(0))\n      throw new Error(',
    killedBy: storage,
  },
];

describe('removing a safety check makes verification fail', () => {
  for (const mutant of MUTANTS) {
    test(`mutant ${mutant.id} is killed`, () => {
      const run = runMutant(mutant);
      expect(run.output).not.toContain('Cannot find module');
      expect(run.output).toContain('(fail)');
      expect({ id: mutant.id, killed: run.killed }).toEqual({
        id: mutant.id,
        killed: true,
      });
    }, 180_000);
  }
});
