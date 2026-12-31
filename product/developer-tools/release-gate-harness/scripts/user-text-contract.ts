// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  boundedTreeWalk,
  firstResult,
  walkSyntax,
} from '@platform/workspace-cli-harness/bounded-walk';
import { workspaceSource } from '@platform/workspace-cli-harness/workspace-model';
import ts from 'typescript';

export type SourceText = { readonly path: string; readonly text: string };

export const RAW_USER_TEXT_ALLOWED: Readonly<Record<string, string>> = {
  'product/observatory/observatory-shared/src/online-now-query.ts':
    'the team console shows what was stored so the team can act on it',
  'product/profile/profile-shared/src/assign-unique-username.ts':
    'compares names to keep them unique and shows none',
  'product/profile/profile-shared/src/claim-username-mutation.ts':
    'compares the current name with the claimed one and shows neither',
  'product/profile/profile-shared/src/ensure-profile-mutation.ts':
    'a suggested name the handler replaces when the rules refuse it',
};

const HANDLE = 'names test handles and route parameters, never the screen';

export const UNWRAPS_USER_TEXT: Readonly<Record<string, string>> = {
  'product/auth/auth-passkey-client/src/use-passkey-attempts.ts':
    'labels the passkey on its owner’s own device with their own name',
  'product/friends/friends-client/src/friend-request-decision-modal.tsx':
    HANDLE,
  'product/friends/friends-client/src/friend-request-notification-card.tsx':
    HANDLE,
  'product/friends/friends-client/src/friend-requests-aside.tsx': HANDLE,
  'product/friends/friends-client/src/friend-user-screen-content.tsx': HANDLE,
  'product/friends/friends-client/src/friend-user-screen-view.tsx': HANDLE,
  'product/friends/friends-client/src/friends-list-screen.tsx': HANDLE,
  'product/friends/friends-client/src/search-friend-result-row.tsx': HANDLE,
  'product/search/search-client/src/search-results-list.tsx': HANDLE,
  'product/spaces/spaces-client/src/use-space-card-data.ts': HANDLE,
  'product/spaces/spaces-client/src/rename-space-modal.tsx':
    'fills the input the host edits their own title in',
  'product/spaces/spaces-client/src/space-share-add-people.tsx':
    'matches what is typed, while the row shows the moderated name',
  'product/search/local-profiles-client/src/profile-order.ts':
    'matches what is typed and drops names the rules hide',
};

const NAME =
  /^(username(_norm)?|spaceTitle|puzzleTitle|\w+(Username|_username))$/;
const PROSE = /^(title|description)$/;
const PROSE_TABLES = /\b(spaces|puzzle_content_\w+)\b/;

function inScope(path: string) {
  const pkg = workspaceSource(path);
  return (
    pkg?.tier === 'product' &&
    (pkg.layer === 'client' || pkg.layer === 'shared') &&
    /\.tsx?$/.test(path)
  );
}

const NOT_APP = /(\.stories\.|\.example\.|harness|\.test\.)/;

export function inUserTextScope(path: string): boolean {
  return inScope(path) && !NOT_APP.test(path);
}

function isRawStringType(type: ts.TypeNode): boolean {
  const found = firstResult([type], (node: ts.TypeNode) => ({
    result: node.kind === ts.SyntaxKind.StringKeyword ? true : null,
    children: ts.isUnionTypeNode(node) ? node.types : [],
  }));
  return found === true;
}

function memberName(name: ts.PropertyName): string {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : '';
}

function declaredTypes(file: ts.SourceFile): Map<string, ts.TypeNode> {
  const found = new Map<string, ts.TypeNode>();
  walkSyntax(file, (node) => {
    if (ts.isTypeAliasDeclaration(node)) found.set(node.name.text, node.type);
  });
  return found;
}

function typeParts(
  type: ts.TypeNode,
  aliases: Map<string, ts.TypeNode>
): readonly ts.TypeNode[] {
  if (ts.isIntersectionTypeNode(type)) return type.types;
  if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName))
    return [];
  const aliased = aliases.get(type.typeName.text);
  return aliased === undefined ? [] : [aliased];
}

function rawLiteralMembers(
  type: ts.TypeNode,
  prose: boolean
): readonly string[] {
  if (!ts.isTypeLiteralNode(type)) return [];
  return type.members.flatMap((member) => {
    if (!ts.isPropertySignature(member) || member.type === undefined) return [];
    const name = memberName(member.name);
    const userText = NAME.test(name) || (prose && PROSE.test(name));
    return userText && isRawStringType(member.type) ? [name] : [];
  });
}

function rawMembers(
  type: ts.TypeNode,
  aliases: Map<string, ts.TypeNode>,
  prose: boolean
): readonly string[] {
  const found: string[] = [];
  boundedTreeWalk(
    [type],
    (node: ts.TypeNode) => typeParts(node, aliases),
    (node) => found.push(...rawLiteralMembers(node, prose))
  );
  return found;
}

function rawRowColumns(
  node: ts.Node,
  aliases: Map<string, ts.TypeNode>
): readonly string[] {
  if (!ts.isTaggedTemplateExpression(node)) return [];
  if (!ts.isIdentifier(node.tag) || node.tag.text !== 'sql') return [];
  const [row] = node.typeArguments ?? [];
  if (row === undefined) return [];
  return rawMembers(row, aliases, PROSE_TABLES.test(node.template.getText()));
}

function rawSchemaField(node: ts.Node): readonly string[] {
  if (!ts.isPropertyAssignment(node)) return [];
  const name = memberName(node.name);
  return NAME.test(name) && node.initializer.getText().startsWith('z.string')
    ? [name]
    : [];
}

function parsed(source: SourceText): ts.SourceFile {
  return ts.createSourceFile(
    source.path,
    source.text,
    ts.ScriptTarget.Latest,
    true,
    source.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
}

export function rawUserTextFields(source: SourceText): readonly string[] {
  const file = parsed(source);
  const aliases = declaredTypes(file);
  const found: string[] = [];
  walkSyntax(file, (node) => {
    found.push(...rawRowColumns(node, aliases), ...rawSchemaField(node));
  });
  return found;
}

function unwraps(source: SourceText): boolean {
  return (
    workspaceSource(source.path)?.layer === 'client' &&
    /\bstoredText\(/.test(source.text)
  );
}

function ledgerErrors(
  label: string,
  ledger: Readonly<Record<string, string>>,
  found: ReadonlyMap<string, string>
): readonly string[] {
  const missing = [...found]
    .filter(([path]) => ledger[path] === undefined)
    .map(([path, detail]) => `[user-text] ${path}: ${detail}`);
  const stale = Object.keys(ledger)
    .filter((path) => !found.has(path))
    .map((path) => `[user-text] ${path}: remove its stale ${label} entry`);
  return [...missing, ...stale];
}

export function userTextViolations(
  sources: readonly SourceText[],
  raw = RAW_USER_TEXT_ALLOWED,
  unwrapping = UNWRAPS_USER_TEXT
): readonly string[] {
  const rawFound = new Map<string, string>();
  const unwrapFound = new Map<string, string>();
  for (const source of sources.filter((entry) => inUserTextScope(entry.path))) {
    const fields = rawUserTextFields(source);
    if (fields.length > 0)
      rawFound.set(
        source.path,
        `type ${fields.join(', ')} as UserWritten so it can only be shown through moderation`
      );
    if (unwraps(source))
      unwrapFound.set(
        source.path,
        'storedText() takes user text out of moderation; show it with a display helper, or record why it is never shown'
      );
  }
  return [
    ...ledgerErrors('raw-text', raw, rawFound),
    ...ledgerErrors('unwrap', unwrapping, unwrapFound),
  ];
}

export function userTextViolationsForPaths(
  paths: readonly string[],
  root: string
): readonly string[] {
  return userTextViolations(
    paths.filter(inUserTextScope).flatMap((path) => {
      try {
        return [{ path, text: readFileSync(join(root, path), 'utf8') }];
      } catch {
        return [];
      }
    })
  );
}
