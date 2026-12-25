// @io-wall-ok process

import { devStackOptions } from './dev-options';
import { resolveDevRepoRoot } from './dev-repo-root';
import { removeManifest } from './manifest';
import { createStackPlan } from './stack-plan';

const options = devStackOptions();
const repoRoot = resolveDevRepoRoot(import.meta.dir);
removeManifest(repoRoot, options.instanceId);
const plan = await createStackPlan(repoRoot, options);
process.stdout.write(
  `[stack] instance ${options.instanceId} — api ${plan.apiOrigin}` +
    `${plan.webOrigin === null ? '' : `, web ${plan.webOrigin}`}\n`
);
