import type { Plugin } from 'vite';

const ZOD_SCHEMAS = /\/zod\/v4\/classic\/schemas\.js$/;
const DESCRIBE_AS_JSON =
  /^\s*inst\._zod\.processJSONSchema = \(ctx, json, params\) => processors\.\w+\(inst, ctx, json, params\);$/gm;
const JSON_SCHEMA_METHODS =
  /^import \{ createStandardJSONSchemaMethod, createToJSONSchemaMethod \} from "\.\.\/core\/to-json-schema\.js";$/m;
const REFUSED_METHODS = [
  "const createToJSONSchemaMethod = () => () => { throw new Error('The browser build makes no JSON schemas'); };",
  'const createStandardJSONSchemaMethod = createToJSONSchemaMethod;',
].join(' ');

export function withoutJsonSchemas(source: string): string {
  return source
    .replace(DESCRIBE_AS_JSON, '')
    .replace(JSON_SCHEMA_METHODS, REFUSED_METHODS);
}

export function zodWithoutJsonSchemas(): Plugin {
  return {
    name: 'zod-without-json-schemas',
    apply: 'build',
    transform: {
      filter: { id: ZOD_SCHEMAS },
      handler: (code) => ({ code: withoutJsonSchemas(code), map: null }),
    },
  };
}
