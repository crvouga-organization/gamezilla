import type {
  ToolContent,
  ToolDocument,
  ToolView,
} from '@platform/ui-tools-server/setup';
export class SetupError extends Error {}
export const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
};

export type Page = {
  content: ToolContent;
  warnings?: string[];
  data?: unknown;
  done?: boolean;
  failed?: boolean;
  download?: Blob;
};
export type Tool<V extends ToolDocument = ToolDocument> = {
  readonly liveStatus?: (() => Promise<string>) | undefined;
  readonly active?: boolean;
  pause?: (data: FormData) => void | Promise<void>;
  title: string;
  view: () => V;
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
export type LocalOperation = Pick<
  Tool<ToolContent>,
  'view' | 'submit' | 'pause'
>;
export type AgentTool = Tool<ToolView> & { agent: AgentSpec };
