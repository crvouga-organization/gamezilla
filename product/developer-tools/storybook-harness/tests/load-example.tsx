import { pathToFileURL } from 'node:url';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { spaceStoryViewpoint } from '@product/space-ui-client/fixtures/space-story-viewpoint';
import type { Component } from 'solid-js';

const workspaces = readWorkspaces(findWorkspaceRoot(import.meta.dirname));
const spaceSources = new Set(
  ['@product/space-setup-client', '@product/space-ui-client'].map(
    (name) =>
      new URL(
        'src/',
        pathToFileURL(workspaceByName(workspaces, name).directory + '/')
      ).href
  )
);

function isExampleModule(value: unknown): value is { default: Component } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'default' in value &&
    typeof value.default === 'function'
  );
}

export async function loadExample(file: string, root: URL): Promise<Component> {
  const loaded: unknown = await import(new URL(file, root).href);
  if (!isExampleModule(loaded))
    throw new Error(`${file} has no default component export`);
  if (!spaceSources.has(root.href)) return loaded.default;

  const args = {
    viewpoint: spaceStoryViewpoint('host'),
    game: 'lightCycles',
    ready: true,
  };
  const Example: Component<typeof args> = loaded.default;
  return () => <Example {...args} />;
}
