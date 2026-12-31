export type WorkItem = {
  readonly id: string;
  readonly title: string;
  readonly body: string | null;
};
export type Change = { readonly path: string; readonly content: string };
