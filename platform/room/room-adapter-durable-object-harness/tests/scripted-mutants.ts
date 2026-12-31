import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const server = 'platform/room/room-server/src';
const adapter = 'platform/room/room-adapter-durable-object-server/src';
const stored = 'platform/room/room-adapter-durable-object-shared/src';
const grouped = 'tests/grouped-saves.test.ts';
const packed = 'tests/packed-rows.test.ts';
const forgotten = 'tests/forgotten-room.test.ts';
const timersAreGone =
  /\(fail\).*are gone with it, also one the last message starts/;
const newTimersRing = /\(fail\).*of a new game ring in time/;

const mutants: readonly Mutant[] = [
  {
    id: 'returned-moves-are-ignored',
    file: `${stored}/storage.ts`,
    find: "if (beyond.outcome !== 'restored') return beyond.outcome;",
    replace: "if (beyond.outcome !== 'refused') return 'known';",
    test: 'tests/told-moves.property.test.ts',
    evidence:
      /\(fail\).*no move a player was told about is lost while both come back within ten seconds/,
  },
  {
    id: 'a-crash-goes-unnoticed',
    file: `${stored}/unsaved-tail.ts`,
    find: 'this.missing = held?.after !== storedRowLastSeq(last);',
    replace: 'this.missing = false;',
    test: grouped,
    evidence: /\(fail\).*gets the moves it had not saved back from the phones/,
  },
  {
    id: 'nobody-waits-for-the-second-player',
    file: `${server}/missing-entries.ts`,
    find: 'const PLAYERS_WAIT_MS = 10_000;',
    replace: 'const PLAYERS_WAIT_MS = 1;',
    test: grouped,
    evidence: /\(fail\).*waits ten seconds for the second player/,
  },
  {
    id: 'one-phone-is-enough-to-go-on',
    file: `${server}/missing-entries.ts`,
    find: 'keepers.every((one) => this.back.has(one))',
    replace: 'keepers.some((one) => this.back.has(one))',
    test: grouped,
    evidence: /\(fail\).*waits ten seconds for the second player/,
  },
  {
    id: 'a-spectator-ends-the-wait',
    file: `${server}/missing-entries.ts`,
    find: 'keepers.length === 0 || keepers.includes(person)',
    replace: 'keepers.length >= 0 || keepers.includes(person)',
    test: grouped,
    evidence:
      /\(fail\).*does not end the wait for the players by coming back first/,
  },
  {
    id: 'a-phone-forgets-its-own-moves',
    file: 'platform/room/room-client/src/room-client-core.ts',
    find: '  core.queue = commandsAtRisk(core);',
    replace: '  core.queue = [...core.queue];',
    test: grouped,
    evidence: /\(fail\).*that its player brings back, however late/,
  },
  {
    id: 'an-old-app-hears-of-moves-at-risk',
    file: `${server}/room-server-session.ts`,
    find: 'else await deps.storage.unsaved?.save(deps.topic);',
    replace: 'else await deps.storage.unsaved?.read(deps.topic);',
    test: grouped,
    evidence:
      /\(fail\).*is only told what is saved by an app that keeps no moves/,
  },
  {
    id: 'moves-wait-for-somebody-alone',
    file: `${server}/room-server-unsaved.ts`,
    find: 'keepers.every((keeper) => here.has(keeper)) &&',
    replace: 'keepers.some((keeper) => here.has(keeper)) &&',
    test: grouped,
    evidence: /\(fail\).*while only one person is there/,
  },
  {
    id: 'moves-wait-with-a-single-keeper',
    file: `${server}/room-server-unsaved.ts`,
    find: 'const FEWEST_KEEPERS = 2;',
    replace: 'const FEWEST_KEEPERS = 1;',
    test: grouped,
    evidence: /\(fail\).*of a game with a single player/,
  },
  {
    id: 'an-app-that-keeps-nothing-is-trusted',
    file: `${server}/room-server-unsaved.ts`,
    find: 'reader.keepsEntries?.() === true)',
    replace: 'reader.keepsEntries?.() !== undefined)',
    test: grouped,
    evidence: /\(fail\).*while an app that does not keep moves is there/,
  },
  {
    id: 'private-moves-wait',
    file: `${server}/room-server-unsaved.ts`,
    find: 'privateEntryView(module, entries) === null',
    replace: 'privateEntryView(module, entries) !== undefined',
    test: grouped,
    evidence: /\(fail\).*that only some may see, or that sets something off/,
  },
  {
    id: 'moves-with-effects-wait',
    file: `${server}/room-server-unsaved.ts`,
    find: 'effects.every((effect) => CancelScheduleEffect.is(effect)) &&',
    replace: '',
    test: grouped,
    evidence: /\(fail\).*that only some may see, or that sets something off/,
  },
  {
    id: 'a-player-takes-moves-along',
    file: `${adapter}/adapter-base.ts`,
    find: 'this.storageFlushes.scheduleModuleFlush(meta.moduleName);',
    replace: 'this.storageFlushes.scheduleModuleFlush;',
    test: grouped,
    evidence: /\(fail\).*when the room is awake/,
  },
  {
    id: 'a-sleeping-room-misses-who-leaves',
    file: `${adapter}/adapter-base.ts`,
    find: 'await this.ensureRestored(ws);',
    replace: 'if (!this.restored) return;',
    test: grouped,
    evidence: /\(fail\).*when the room is asleep/,
  },
  {
    id: 'the-line-that-breaks-is-forgotten',
    file: `${adapter}/adapter-base.ts`,
    find: 'this.leaving = leaving;',
    replace: 'this.leaving = undefined;',
    test: grouped,
    evidence:
      /\(fail\).*when everybody is cut off at once while the room is asleep/,
  },
  {
    id: 'forged-moves-are-believed',
    file: `${stored}/seal.ts`,
    find: 'if (!SEAL.test(seal)) return false;',
    replace: 'if (SEAL.test(seal)) return true;',
    test: grouped,
    evidence: /\(fail\).*cannot add a move the room never sealed/,
  },
  {
    id: 'a-phone-with-another-story-is-believed',
    file: `${stored}/storage.ts`,
    find: "if (!this.tail.isMissing || !this.tail.hasSealKey) return 'refused';",
    replace:
      "if (!this.tail.isMissing || !this.tail.hasSealKey) return 'known';",
    test: grouped,
    evidence: /\(fail\).*starts over when the room went on without it/,
  },
  {
    id: 'the-game-is-judged-too-early',
    file: `${server}/missing-entries.ts`,
    find: 'now() - this.since < JUDGES_WAIT_MS',
    replace: 'now() - this.since < 0',
    test: grouped,
    evidence: /\(fail\).*is refused until a player is back/,
  },
  {
    id: 'a-room-without-notes-waits-forever',
    file: `${adapter}/hibernation-restore.ts`,
    find: 'if (server.missesEntries) {',
    replace: 'if (server.missesEntries && ws === deps.leaving) {',
    test: grouped,
    evidence:
      /\(fail\).*when the phones never noticed it: they are asked to come back/,
  },
  {
    id: 'an-outdated-app-takes-its-moves-along',
    file: `${adapter}/hibernation-restore.ts`,
    find: 'await saveWhatOutdatedAppsHold(deps, sockets);',
    replace: '',
    test: grouped,
    evidence: /\(fail\).*first saves the moves that app held/,
  },
  {
    id: 'a-timer-called-off-forces-a-save',
    file: `${server}/room-server-unsaved.ts`,
    find: 'effects.every((effect) => CancelScheduleEffect.is(effect)) &&',
    replace: 'effects.length === 0 &&',
    test: grouped,
    evidence: /\(fail\).*only calls a timer off waits like any other/,
  },
  {
    id: 'who-keeps-is-forgotten-asleep',
    file: `${adapter}/hibernation-restore.ts`,
    find: 'keepsEntries: attachment.keepsEntries === true,',
    replace: 'keepsEntries: false,',
    test: grouped,
    evidence:
      /\(fail\).*a room that sleeps between the moves goes on and saves no more often/,
  },
  {
    id: 'notes-grow-without-end',
    file: `${adapter}/entry-holders.ts`,
    find: 'if (utf8Encoder.encode(JSON.stringify(held)).byteLength > MAX_HELD_BYTES)\n        return false;',
    replace:
      'if (utf8Encoder.encode(JSON.stringify(held)).byteLength > MAX_HELD_BYTES)\n        return true;',
    test: grouped,
    evidence: /\(fail\).*that is too long for the note of a connection/,
  },
  {
    id: 'long-rows-stay-long',
    file: `${stored}/packed-rows.ts`,
    find: 'if (text.length < packFrom) return row;',
    replace: 'if (text.length > 0) return row;',
    test: packed,
    evidence: /\(fail\).*reads every row back as it was written/,
  },
  {
    id: 'rows-from-before-are-unreadable',
    file: `${stored}/packed-rows.ts`,
    find: 'if (!isPacked(row)) return row;',
    replace: 'if (!isPacked(row)) return undefined;',
    test: packed,
    evidence: /\(fail\).*reads every row back as it was written/,
  },
  {
    id: 'a-transaction-is-handed-packed-rows',
    file: `${stored}/packed-storage.ts`,
    find: 'body(new PackedRows(tx, this.packFrom))',
    replace: 'body(tx)',
    test: packed,
    evidence: /\(fail\).*reads every row back as it was written/,
  },
  {
    id: 'the-last-message-is-saved-after-all',
    file: `${server}/room-server-farewell.ts`,
    find: 'isLast === true ? storage.forget?.bind(storage, topic) : undefined;',
    replace:
      'isLast === null ? storage.forget?.bind(storage, topic) : undefined;',
    test: forgotten,
    evidence: /\(fail\).*tells everybody.*and keeps nothing/,
  },
  {
    id: 'old-news-fills-an-emptied-room',
    file: `${server}/room-server-farewell.ts`,
    find: '(forget !== undefined || mayBegin === false)',
    replace: '(forget !== undefined || mayBegin === null)',
    test: forgotten,
    evidence: /\(fail\).*is not filled again by old news/,
  },
  {
    id: 'a-refused-last-message-empties-the-room',
    file: `${server}/room-server-farewell.ts`,
    find: 'if (!receipt.ok) return receipt;',
    replace: 'if (!receipt.ok) await forget();',
    test: forgotten,
    evidence: /\(fail\).*forgets nothing when it refuses the message/,
  },
  {
    id: 'an-emptied-room-goes-on-from-memory',
    file: `${server}/room-server-farewell.ts`,
    find: '  await startOver();',
    replace: '  if (!receipt.ok) await startOver();',
    test: forgotten,
    evidence:
      /\(fail\).*changes and writes nothing when the message comes again/,
  },
  {
    id: 'a-result-is-told-before-the-room-is-emptied',
    file: `${server}/room-server-farewell.ts`,
    find: '      await forget();\n      isForgotten = true;\n      await ledger.tell(commit);',
    replace:
      '      await ledger.tell(commit);\n      await forget();\n      isForgotten = true;',
    test: forgotten,
    evidence: /\(fail\).*loses nothing when its storage cannot be emptied/,
  },
  {
    id: 'a-late-phone-fills-an-empty-room',
    file: `${server}/room-server-command.ts`,
    find: 'const isKept = log.lastSeq > 0;',
    replace: 'const isKept = log.lastSeq >= 0;',
    test: forgotten,
    evidence: /\(fail\).*stays empty when somebody who was away for the end/,
  },
  {
    id: 'the-last-message-starts-a-timer',
    file: `${server}/room-server-ledger.ts`,
    find: 'this.plan({ ...args, effects: [] })',
    replace: 'this.plan(args)',
    test: forgotten,
    evidence: timersAreGone,
  },
  {
    id: 'timers-outlive-the-room',
    file: `${stored}/do-schedule.ts`,
    find: 'await runtime.replaceAll([]);',
    replace: 'await runtime.rearm();',
    test: forgotten,
    evidence: timersAreGone,
  },
  {
    id: 'a-deleted-alarm-is-trusted',
    file: `${stored}/do-schedule.ts`,
    find: 'this.neededByModule.delete(moduleName);\n    this.armedAt = undefined;',
    replace: 'this.neededByModule.delete(moduleName);',
    test: forgotten,
    evidence: newTimersRing,
  },
  {
    id: 'an-alarm-does-not-know-its-room',
    file: `${stored}/do-schedule.ts`,
    find: 'if (at !== null) await noteTopic();',
    replace: '',
    test: forgotten,
    evidence: newTimersRing,
  },
  {
    id: 'a-message-that-changes-nothing-is-saved',
    file: `${server}/room-server-inject.ts`,
    find: 'if (events.length + effects.length > 0)',
    replace: 'if (events.length + effects.length >= 0)',
    test: forgotten,
    evidence: newTimersRing,
  },
  {
    id: 'visitors-are-written-down-in-an-empty-room',
    file: `${server}/room-server-presence.ts`,
    find: 'if (this.isOwed) {\n      this.pendingDeparted.clear();\n      return;\n    }',
    replace: '',
    test: forgotten,
    evidence: /\(fail\).*writes them down only once it knows its people/,
  },
  {
    id: 'a-deleted-account-fills-an-empty-room',
    file: `${server}/room-server-erasure.ts`,
    find: 'if (tip === 0) return;',
    replace: 'if (tip < 0) return;',
    test: forgotten,
    evidence: /\(fail\).*has nobody to forget when an account is deleted/,
  },
  {
    id: 'a-shared-object-is-emptied',
    file: `${stored}/packed-storage.ts`,
    find: '.every((key) => key.startsWith(prefix))',
    replace: '.every((key) => key.length > 0)',
    test: forgotten,
    evidence:
      /\(fail\).*a room that shares its object with another room does not take/,
  },
];

export const campaign = {
  entry: import.meta,
  mutants,
  poolId: 'room-adapter-durable-object-harness-ts',
} satisfies ScriptedCampaign;
runMutations(campaign);
