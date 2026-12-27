import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  canManageOrganization,
  isGithubSecurity,
  organizationSecurityChanges,
  repositorySecurityChanges,
} from '@product/infra-server/github-security';
import { parseShape } from '@product/infra-server/wire-shape';

const desired = parseShape(
  isGithubSecurity,
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../infra-shared/tofu/github-security.json'),
      'utf8'
    )
  ),
  'github-security.json'
);
const REPOSITORY = 'example/product';
const ROOT = 'orgs/example/code-security/configurations';
const live = {
  id: 7,
  name: 'Recommended without CodeQL',
  ...desired.organization.configuration,
};

function repo(id: number, name: string, visibility = 'public') {
  return { id, full_name: `example/${name}`, visibility, archived: false };
}

const converged = {
  configurations: [live],
  defaults: [{ default_for_new_repos: 'public', configuration: { id: 7 } }],
  attachments: [{ status: 'attached', repository: { id: 2 } }],
  repositories: [repo(1, 'product'), repo(2, 'other')],
};

test('CodeQL default setup stays off here and in the organization configuration', () => {
  expect(desired.repository.code_scanning_default_setup).toBe('not-configured');
  expect(
    desired.organization.configuration['code_scanning_default_setup']
  ).toBe('disabled');
  expect(desired.organization.configuration['secret_scanning']).toBe('enabled');
  expect(desired.organization.configuration['dependabot_alerts']).toBe(
    'enabled'
  );
});

test('repository setup changes only when it differs', () => {
  expect(
    repositorySecurityChanges(desired, REPOSITORY, 'not-configured')
  ).toEqual([]);
  expect(
    repositorySecurityChanges(desired, REPOSITORY, 'configured')
  ).toMatchObject([
    {
      method: 'PATCH',
      path: 'repos/example/product/code-scanning/default-setup',
      body: { state: 'not-configured' },
    },
  ]);
});

test('a converged organization needs no change', () => {
  expect(organizationSecurityChanges(desired, REPOSITORY, converged)).toEqual(
    []
  );
});

test('a missing configuration is created before anything refers to it', () => {
  expect(
    organizationSecurityChanges(desired, REPOSITORY, {
      ...converged,
      configurations: [{ id: 17, name: 'GitHub recommended' }],
    })
  ).toMatchObject([
    { method: 'POST', path: ROOT, body: desired.organization.configuration },
  ]);
});

test('changed settings, default and detached repositories are each repaired', () => {
  expect(
    organizationSecurityChanges(desired, REPOSITORY, {
      configurations: [
        { ...live, ...{ code_scanning_default_setup: 'enabled' } },
      ],
      defaults: [
        { default_for_new_repos: 'public', configuration: { id: 17 } },
      ],
      attachments: [{ status: 'removed', repository: { id: 2 } }],
      repositories: converged.repositories,
    })
  ).toMatchObject([
    {
      method: 'PATCH',
      path: `${ROOT}/7`,
      body: { code_scanning_default_setup: 'disabled' },
    },
    {
      method: 'PUT',
      path: `${ROOT}/7/defaults`,
      body: { default_for_new_repos: 'public' },
    },
    {
      method: 'POST',
      path: `${ROOT}/7/attach`,
      body: { scope: 'selected', selected_repository_ids: [2] },
    },
  ]);
});

test('private, archived and self-managed repositories are never attached', () => {
  expect(
    organizationSecurityChanges(desired, REPOSITORY, {
      ...converged,
      repositories: [
        ...converged.repositories,
        repo(3, 'secret', 'private'),
        { ...repo(4, 'old'), archived: true },
      ],
    })
  ).toEqual([]);
});

test('organization settings need the admin:org scope when a token lists scopes', () => {
  expect(canManageOrganization('X-Oauth-Scopes: repo, admin:org\r\n')).toBe(
    true
  );
  expect(canManageOrganization('X-Oauth-Scopes: repo, read:org\r\n')).toBe(
    false
  );
  expect(canManageOrganization('Content-Type: application/json\r\n')).toBe(
    true
  );
});
