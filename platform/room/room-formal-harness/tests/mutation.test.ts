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

const batches = {
  package: '@platform/room-harness',
  file: 'command-batches.contract.test.ts',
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
    file: 'attached-connection.ts',
    search: '    !isReservedRoomIdentity(actor.id),',
    replace: '    true,',
    killedBy: hardening,
  },
  {
    id: 'keep-service-grant',
    package: '@platform/room-server',
    file: 'attached-connection.ts',
    search: 'withoutServiceGrant(requested ?? NO_GRANTS)',
    replace: '(requested ?? NO_GRANTS)',
    killedBy: hardening,
  },
  {
    id: 'trust-frame-identity',
    package: '@platform/room-server',
    file: 'attached-connection.ts',
    search: '    identity === connection.actor.id,',
    replace: '    true,',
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
    id: 'undecided-command-stays-unanswered',
    package: '@platform/room-server',
    file: 'room-server-command.ts',
    search:
      '  if (result === null) {\n    await args.reject(command.id, UNDECIDED_ERROR, conn.send, conn.actor.id);\n    throw failure;',
    replace: '  if (result === null) {\n    throw failure;',
    killedBy: contract,
  },
  {
    id: 'success-without-events-hangs',
    package: '@platform/room-server',
    file: 'room-server-command.ts',
    search: '    if (result.ok) requireEvents(result.events);\n',
    replace: '',
    killedBy: contract,
  },
  {
    id: 'storage-commits-over-a-refusal',
    package: '@platform/room-adapter-durable-object-shared',
    file: 'storage.ts',
    search: "      if (decided?.kind === 'rejected')\n        throw new Error(",
    replace: '      if (Boolean(0))\n        throw new Error(',
    killedBy: storage,
  },
  {
    id: 'tell-several-commands-before-they-are-saved',
    package: '@platform/room-server',
    file: 'room-server-ledger.ts',
    search:
      '    await this.save(staged);\n    await this.ports.saved(staged);\n',
    replace:
      '    await this.ports.saved(staged);\n    await this.save(staged);\n',
    killedBy: batches,
  },
  {
    id: 'keep-the-state-of-commands-that-were-not-saved',
    package: '@platform/room-server',
    file: 'room-server-ledger.ts',
    search: '    } catch (error) {\n      this.failed = true;\n',
    replace: '    } catch (error) {\n',
    killedBy: batches,
  },
  {
    id: 'refuse-before-the-commands-ahead-are-saved',
    package: '@platform/room-server',
    file: 'room-server-command.ts',
    search: 'args.process(command, refuseLater)',
    replace: 'args.process(command, args.reject)',
    killedBy: batches,
  },
  {
    id: 'decide-several-commands-on-an-outdated-live-game',
    package: '@platform/room-server',
    file: 'room-server-decisions.ts',
    search: '(playing ? work() : ledger.together(work))',
    replace: 'ledger.together(work)',
    killedBy: batches,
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
