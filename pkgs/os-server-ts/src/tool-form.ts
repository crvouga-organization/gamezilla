export class SetupError extends Error {}
export const escape = (value: string) => Bun.escapeHTML(value);
export const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
};

export type Page = {
  html: string;
  data?: unknown;
  done?: boolean;
  failed?: boolean;
  download?: Blob;
};
export type Tool = {
  readonly active?: boolean;
  pause?: (data: FormData) => void;
  title: string;
  view: () => string;
  submit: (data: FormData) => Promise<Page>;
};

export type AgentSpec = {
  inputs: Record<
    string,
    'string' | 'boolean' | 'integer' | 'file' | 'strings' | readonly string[]
  >;
  required?: readonly string[];
  writes?: string;
  readOnlyScope?: string;
  notes?: string;
  execute?: (data: FormData) => Promise<Page>;
};
export type AgentTool = Tool & { agent: AgentSpec };
