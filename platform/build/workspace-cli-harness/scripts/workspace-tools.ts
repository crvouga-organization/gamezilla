import {
  arrayOf,
  isSafeInteger,
  isString,
  objectOf,
  recordOf,
} from './checked-shape';
import { readChecked } from './lint-package-inputs';

export const workspace = readChecked(
  'platform/build/workspace-cli-harness/workspace-tools.json',
  objectOf({
    requiredFiles: arrayOf(isString),
    knownBugsDir: isString,
    verification: objectOf({
      releaseJourneys: arrayOf(isString),
      root: arrayOf(isString),
      beforeJourneys: arrayOf(isString),
      packages: arrayOf(isString),
      identity: arrayOf(isString),
      prRoot: arrayOf(isString),
      prPackages: arrayOf(isString),
      deploymentPrefix: isString,
      deploymentChecks: arrayOf(isString),
      deploymentTests: arrayOf(isString),
      prPrerequisites: arrayOf(isString),
      tools: recordOf(arrayOf(isString)),
    }),
    verificationNamespace: objectOf({
      files: arrayOf(isString),
      path: arrayOf(isString),
    }),
    cacheInputs: isString,
    browserVersion: isString,
    soloPackages: arrayOf(isString),
    taskCostFloors: recordOf(isSafeInteger),
  })
);
