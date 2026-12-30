import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceFiles,
} from '@platform/fs-server/workspaces';
import ts from 'typescript';

const ROOT = findWorkspaceRoot(import.meta.dirname);
const MOST_NODES_IN_A_FILE = 100_000;
const NOT_SHIPPED = /\.(?:stories|example|test|checks)\.tsx$/;

const SLOT_BY_FRAME: Readonly<Record<string, string>> = {
  Page: 'decision',
  Activity: 'decision',
  Preparation: 'next',
  TournamentSetup: 'next',
  GameLobbyScreen: 'dock',
};
const LOBBY_COMMAND = 'PreparationStep';

const HANDED_TO_SLOT = 'its screen hands it to the frame’s slot';
const DIALOG = 'closes a dialog, which has its own foot';
const CARD = 'belongs to one card of the page, not to the page';
const PLAY = 'a move or the way on inside a running game';
const BUILDER =
  'the builder pins nothing over its board, see builder-publish-bar-covers-content';
const RECOVERY = 'the only thing on a page that has nothing to show';
const RECORD = 'the next pairing, beside the progress it moves on';

const REASON_BY_COMPONENT: Readonly<Record<string, string>> = {
  'product/app-shell/ui-shell-client/src/evidence-draft.tsx EvidenceSubmission':
    DIALOG,
  'product/billing/billing-client/src/subscription-actions.tsx CheckAgainButton':
    CARD,
  'product/billing/billing-client/src/subscription-actions.tsx SubscriptionActionList':
    CARD,
  'product/billing/billing-client/src/subscription-actions.tsx SubscribeOffer':
    CARD,
  'product/games/word-tiles/word-tiles-client/src/word-tiles-challenge.tsx ChallengeAnswers':
    PLAY,
  'product/games/word-tiles/word-tiles-client/src/word-tiles-puzzle-player-view.tsx PuzzleActions':
    PLAY,
  'product/games/word-tiles/word-tiles-client/src/word-tiles-puzzle-status.tsx WordTilesPuzzleStatus':
    PLAY,
  'product/play/game-board-ui-client/src/word-tile-workbench/word-tile-moves.tsx CommitMove':
    PLAY,
  'product/play/game-puzzle-client/src/catalogue-load-hub-view.tsx SourceButtons':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/catalogue-load-hub-view.tsx StartOrStopButton':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/catalogue-load-source-view.tsx SaveSource':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/catalogue-load-source-view.tsx SourceDone':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/content-start-attempt.tsx ContentStartAttempt':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/content-start-attempt.tsx ContinueAttemptButton':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/puzzle-feed-setup-view.tsx StartButton':
    HANDED_TO_SLOT,
  'product/play/game-puzzle-client/src/puzzle-pack-attempt-next.tsx NextPackButton':
    PLAY,
  'product/play/game-puzzle-client/src/puzzle-pack-attempt-next.tsx PuzzlePackAttemptNext':
    PLAY,
  'product/play/game-puzzle-client/src/puzzle-pack-attempt-progress-view.tsx MorePuzzles':
    PLAY,
  'product/play/game-puzzle-client/src/puzzle-pack-overview.tsx PackNextButton':
    CARD,
  'product/play/game-puzzle-client/src/puzzle-pack-overview.tsx PackWayOn':
    CARD,
  'product/play/game-puzzle-client/src/puzzle-pack-practice-choices.tsx DailyActions':
    CARD,
  'product/play/game-session-client/src/tournament-route.tsx MissingTournament':
    RECOVERY,
  'product/play/game-session-client/src/tournament-table.tsx TournamentTable':
    RECORD,
  'product/play/how-to-play-client/src/lesson-complete-dialog.tsx PracticeNext':
    DIALOG,
  'product/puzzles/puzzle-pack-builder-client/src/puzzle-pack-editor.tsx CreateInPack':
    BUILDER,
};

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function attribute(tag: Tag, name: string): string | undefined {
  const found = tag.attributes.properties.find(
    (property) =>
      ts.isJsxAttribute(property) && property.name.getText() === name
  );
  return found && ts.isJsxAttribute(found)
    ? found.initializer?.getText()
    : undefined;
}

function isMainCommand(node: ts.Node): node is Tag {
  return (
    (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
    node.tagName.getText() === 'Action' &&
    attribute(node, 'scope') === '"step"' &&
    attribute(node, 'purpose')?.includes('primary') === true
  );
}

function holdsCommand(node: ts.Node): boolean {
  if (ts.isJsxElement(node))
    return node.openingElement.tagName.getText() === LOBBY_COMMAND;
  return (
    ts.isJsxAttribute(node) &&
    SLOT_BY_FRAME[node.parent.parent.tagName.getText()] === node.name.getText()
  );
}

function childrenOf(node: ts.Node): readonly ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children;
}

function componentOf(command: ts.Node): string {
  const component = ts.findAncestor(command, ts.isFunctionDeclaration);
  return component?.name?.text ?? '';
}

function outsideSlots(path: string, code: string): string[] {
  const file = ts.createSourceFile(
    path,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const found: string[] = [];
  const walk = boundedWalk<ts.Node>(
    [file],
    childrenOf,
    (node) => {
      if (isMainCommand(node) && !ts.findAncestor(node, holdsCommand))
        found.push(`${path} ${componentOf(node)}`);
    },
    MOST_NODES_IN_A_FILE
  );
  expect(walk.complete).toBe(true);
  return found;
}

test('a main command in the content is found, one in its slot is not', () => {
  const screen = (content: string, frame: string) =>
    outsideSlots(
      'screen.tsx',
      `function Setup() { return <Preparation ${frame}>${content}</Preparation>; }`
    );
  const command = '<Action purpose="primary" scope="step" />';
  expect(screen(command, 'next={null}')).toEqual(['screen.tsx Setup']);
  expect(screen('', `next={<Show>${command}</Show>}`)).toEqual([]);
  expect(screen('', `help={${command}}`)).toEqual(['screen.tsx Setup']);
  expect(screen(`<${LOBBY_COMMAND}>${command}</${LOBBY_COMMAND}>`, '')).toEqual(
    []
  );
  expect(screen('<Action purpose="primary" scope="item" />', '')).toEqual([]);
});

test('every main command sits in the slot of its frame, or says why not', () => {
  const outside = workspaceFiles(readWorkspaces(ROOT), 'src/**/*.tsx')
    .filter((path) => !NOT_SHIPPED.test(path))
    .flatMap((path) => {
      const code = readFileSync(resolve(ROOT, path), 'utf8');
      return code.includes('scope="step"') ? outsideSlots(path, code) : [];
    });
  expect([...new Set(outside)].sort()).toEqual(
    Object.keys(REASON_BY_COMPONENT).sort()
  );
});
