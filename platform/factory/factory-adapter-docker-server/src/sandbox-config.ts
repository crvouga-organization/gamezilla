export type SandboxConfig = {
  readonly image: string;
  readonly dockerfile: string;
  readonly format: (paths: readonly string[]) => string | undefined;
};
