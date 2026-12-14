import type { Screen } from './setup-screen';
export class SetupError extends Error {}
export const escape = (value: string) => Bun.escapeHTML(value);
export const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
};

export type Page = {
  message: string;
  links?: Record<string, string>;
  data?: unknown;
  done?: boolean;
  failed?: boolean;
  download?: Blob;
};
export type Tool = {
  readonly active?: boolean;
  pause?: (data: FormData) => void | Promise<void>;
  title: string;
  view: () => Screen;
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
};
export type AgentTool = {
  title: string;
  agent: AgentSpec;
  execute: (data: FormData) => Promise<Pick<Page, 'done' | 'failed' | 'data'>>;
};
