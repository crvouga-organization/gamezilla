import {
  bool,
  dict,
  type Infer,
  list,
  nonEmptyText,
  num,
  oneOf,
  shape,
  text,
} from './wire-shape';

export const isGithubSecurity = shape({
  repository: shape({
    code_scanning_default_setup: oneOf(['configured', 'not-configured']),
  }),
  organization: shape({
    default_for_new_repos: oneOf(['public', 'private_and_internal', 'all']),
    configuration: dict(nonEmptyText),
  }),
});
export type GithubSecurity = Infer<typeof isGithubSecurity>;

export const isDefaultSetup = shape({ state: text });
export const isConfigurations = list(shape({ id: num, name: text }));
export const isConfigurationDefaults = list(
  shape({ default_for_new_repos: text, configuration: shape({ id: num }) })
);
export const isAttachmentPages = list(
  list(shape({ status: text, repository: shape({ id: num }) }))
);
export const isRepositoryPages = list(
  list(shape({ id: num, full_name: text, visibility: text, archived: bool }))
);

export type SecurityChange = {
  readonly summary: string;
  readonly method: 'PATCH' | 'POST' | 'PUT';
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
};

export type OrganizationSecurity = {
  readonly configurations: Infer<typeof isConfigurations>;
  readonly defaults: Infer<typeof isConfigurationDefaults>;
  readonly attachments: Infer<typeof isAttachmentPages>[number];
  readonly repositories: Infer<typeof isRepositoryPages>[number];
};

const DETACHED = new Set(['detached', 'removed', 'removed_by_enterprise']);

export function repositorySecurityChanges(
  desired: GithubSecurity,
  repository: string,
  state: string
): readonly SecurityChange[] {
  const wanted = desired.repository.code_scanning_default_setup;
  if (state === wanted) return [];
  return [
    {
      summary: `CodeQL default setup: ${state} -> ${wanted}`,
      method: 'PATCH',
      path: `repos/${repository}/code-scanning/default-setup`,
      body: { state: wanted },
    },
  ];
}

function settingsChanges(
  desired: GithubSecurity,
  root: string,
  live: OrganizationSecurity['configurations'][number]
): readonly SecurityChange[] {
  const current = new Map<string, unknown>(Object.entries(live));
  const changed = Object.entries(desired.organization.configuration).filter(
    ([key, value]) => current.get(key) !== value
  );
  if (changed.length === 0) return [];
  return [
    {
      summary: `Update organization security configuration: ${changed.map(([key]) => key).join(', ')}`,
      method: 'PATCH',
      path: `${root}/${String(live.id)}`,
      body: Object.fromEntries(changed),
    },
  ];
}

function defaultChanges(
  desired: GithubSecurity,
  root: string,
  id: number,
  defaults: OrganizationSecurity['defaults']
): readonly SecurityChange[] {
  const wanted = desired.organization.default_for_new_repos;
  if (
    defaults.some(
      (entry) =>
        entry.configuration.id === id && entry.default_for_new_repos === wanted
    )
  )
    return [];
  return [
    {
      summary: `Make it the default for new repositories: ${wanted}`,
      method: 'PUT',
      path: `${root}/${String(id)}/defaults`,
      body: { default_for_new_repos: wanted },
    },
  ];
}

function attachmentChanges(
  root: string,
  id: number,
  repository: string,
  observed: OrganizationSecurity
): readonly SecurityChange[] {
  const attached = new Set(
    observed.attachments
      .filter((entry) => !DETACHED.has(entry.status))
      .map((entry) => entry.repository.id)
  );
  const missing = observed.repositories.filter(
    (entry) =>
      entry.visibility === 'public' &&
      !entry.archived &&
      entry.full_name !== repository &&
      !attached.has(entry.id)
  );
  if (missing.length === 0) return [];
  return [
    {
      summary: `Attach ${String(missing.length)} public repositories: ${missing.map((entry) => entry.full_name).join(', ')}`,
      method: 'POST',
      path: `${root}/${String(id)}/attach`,
      body: {
        scope: 'selected',
        selected_repository_ids: missing.map((entry) => entry.id),
      },
    },
  ];
}

export function organizationSecurityChanges(
  desired: GithubSecurity,
  repository: string,
  observed: OrganizationSecurity
): readonly SecurityChange[] {
  const root = `orgs/${ownerOf(repository)}/code-security/configurations`;
  const wanted = desired.organization.configuration;
  const live = observed.configurations.find(
    (entry) => entry.name === wanted['name']
  );
  if (live === undefined)
    return [
      {
        summary: `Create organization security configuration: ${String(wanted['name'])}`,
        method: 'POST',
        path: root,
        body: wanted,
      },
    ];
  return [
    ...settingsChanges(desired, root, live),
    ...defaultChanges(desired, root, live.id, observed.defaults),
    ...attachmentChanges(root, live.id, repository, observed),
  ];
}

export function ownerOf(repository: string): string {
  const [owner, name, ...rest] = repository.split('/');
  if (!owner || !name || rest.length > 0)
    throw new Error(`Expected owner/name, received ${repository}`);
  return owner;
}

export function canManageOrganization(responseHeaders: string): boolean {
  const scopes = /^x-oauth-scopes:(.*)$/im.exec(responseHeaders)?.[1];
  if (scopes === undefined) return true;
  return scopes
    .split(',')
    .map((scope) => scope.trim())
    .includes('admin:org');
}
