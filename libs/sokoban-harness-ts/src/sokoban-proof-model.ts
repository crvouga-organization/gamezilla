import { editTitleInBuilder } from '@libs/game-puzzle-harness-ts/builder-session';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import {
  builtDefinition,
  editSquare,
  openSokobanBuilder,
} from './sokoban-building';
import { createSokobanDraft } from './sokoban-fixtures';
import type { SokobanHarness } from './sokoban-system';

const ALICE = 'alice:phone';
const BOARDS = [
  ['#####', '#@$.#', '#####'],
  ['~####', '#@$.#', '#####'],
  ['#####', '# $.#', '#####'],
].map((rows) => JSON.stringify({ format: 1, rows }));
const TITLES = ['First Steps', 'Gentle Start'];

const boardIndex = (definition: string): number => BOARDS.indexOf(definition);

const setupPublicationProof = defineAction({
  name: 'setupPublicationProof',
  act: async (s: SokobanHarness) => {
    await createSokobanDraft(s, ALICE, {
      title: TITLES[0] ?? '',
      definition: BOARDS[0] ?? '',
    });
    await openSokobanBuilder(s);
  },
});

const editProofBoard = defineAction({
  name: 'editProofBoard',
  act: async (s: SokobanHarness, next: number) => {
    const from = boardIndex(await builtDefinition(s));
    const outsideA1 = (board: number) => board === 1;
    const worker = (board: number) => board !== 2;
    if (worker(from) && !worker(next)) await editSquare(s, 'erase', 'B2');
    if (outsideA1(from) !== outsideA1(next))
      await editSquare(s, outsideA1(next) ? 'outside' : 'wall', 'A1');
    if (!worker(from) && worker(next)) await editSquare(s, 'worker', 'B2');
  },
});

const editProofDetails = defineAction({
  name: 'editProofDetails',
  act: (s: SokobanHarness, details: number) =>
    editTitleInBuilder.act(s, ALICE, TITLES[details] ?? ''),
});

export const SOKOBAN_PROOF_MODEL_ACTIONS = [
  setupPublicationProof,
  editProofBoard,
  editProofDetails,
] as const;
