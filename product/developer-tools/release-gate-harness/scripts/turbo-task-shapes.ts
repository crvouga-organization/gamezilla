import {
  arrayOf,
  isBoolean,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  recordOf,
} from '@platform/workspace-cli-harness/checked-shape';

const TASK_TABLE = recordOf(
  objectOf({
    dependsOn: optional(arrayOf(isString)),
    cache: optional(isBoolean),
    inputs: optional(arrayOf(isString)),
    outputs: optional(arrayOf(isString)),
    env: optional(arrayOf(isString)),
  })
);
export const PACKAGE_SCRIPTS = objectOf({ scripts: recordOf(isString) });
export const PACKAGE_TURBO = objectOf({ tasks: TASK_TABLE });
export const SPEC_MANIFEST = objectOf({
  specParts: isSafeInteger,
  scripts: optional(recordOf(isString)),
});
export const SPEC_FINGERPRINT = objectOf({ files: recordOf(isString) });
