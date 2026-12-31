import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const privacy =
  'product/permissions/permissions-shared/src/privacy-permission.ts';
const gate =
  'product/permissions/permissions-shared/src/authorize-app-mutation.ts';
const test = 'tests/authorization-boundaries.test.ts';
const boundary = {
  test,
  evidence: /\(fail\) private mutations enforce server proof age/,
};
const resource = {
  file: 'product/permissions/permissions-shared/src/resource-roles.ts',
  test: 'tests/resource-roles.property.test.ts',
  evidence: /\(fail\) resource grants stay with their own actor/,
};
const membership = {
  file: 'product/permissions/permissions-shared/src/space-roles.ts',
  test: 'tests/space-roles.test.ts',
  evidence: /\(fail\) a member who lost their place while connecting has left/,
};
const mutants: readonly Mutant[] = [
  {
    ...resource,
    id: 'let-mirrors-run-the-space',
    find: 'const inControl = scope?.spaceInControl !== false;',
    replace: 'const inControl = true;',
    evidence: /\(fail\) only the controlling host device/,
  },
  {
    ...membership,
    id: 'keep-a-removed-member-connected',
    find: 'grants !== null && !takesPartInSpace(grants)',
    replace: 'false',
  },
  {
    ...resource,
    id: 'accept-blank-identities',
    find: 'actorId.trim().length > 0 && ',
    replace: '',
  },
  {
    ...resource,
    id: 'swap-request-recipient',
    find: 'request?.toUserId',
    replace: 'request?.fromUserId',
  },
  {
    ...resource,
    id: 'swap-request-sender',
    find: 'request?.fromUserId',
    replace: 'request?.toUserId',
  },
  {
    ...resource,
    id: 'give-player-content-access',
    find: 'scope?.puzzleOwnerId',
    replace: 'scope?.puzzlePlayerId',
  },
  {
    ...resource,
    id: 'give-author-attempt-access',
    find: 'scope?.puzzlePlayerId',
    replace: 'scope?.puzzleOwnerId',
  },
  {
    ...resource,
    id: 'delegate-session-to-host',
    find: 'heldBy(actorId, scope?.gameSessionCreatorId)',
    replace: "scope?.spacePresence === 'host'",
  },
  {
    file: privacy,
    test,
    evidence: /\(fail\) export ownership requires the authenticated owner/,
    id: 'omit-owner-check',
    find: 'actorId === ownerId',
    replace: 'true',
  },
  {
    ...boundary,
    file: privacy,
    id: 'extend-proof-lifetime',
    find: 'age >= ACCOUNT_PROOF_MAX_AGE_MS',
    replace: 'age > ACCOUNT_PROOF_MAX_AGE_MS',
  },
  {
    ...boundary,
    file: privacy,
    id: 'accept-future-proof',
    find: 'age < 0 || ',
    replace: '',
  },
  {
    ...boundary,
    file: privacy,
    id: 'accept-invalid-proof-time',
    find: '!Number.isFinite(age) || ',
    replace: '',
  },
  {
    ...boundary,
    file: gate,
    id: 'skip-export-proof',
    find: 'declared === PERMISSION.profileExportData',
    replace: 'false',
  },
  {
    ...boundary,
    file: gate,
    id: 'skip-deletion-proof',
    find: 'declared === PERMISSION.profileDeleteAccount',
    replace: 'false',
  },
  {
    ...boundary,
    file: gate,
    id: 'allow-undeclared-action',
    find: 'if (declared === undefined) {',
    replace: 'if (declared === undefined) { return;',
  },
  {
    ...boundary,
    file: gate,
    id: 'accept-denied-grant',
    find: 'if (!decision.allowed)',
    replace: 'if (false)',
  },
];
export const campaign = {
  poolId: 'permissions-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
