export type SandboxConfig = {
  readonly image: string;
  readonly dockerfile: string;
  readonly validate?: (paths: readonly string[]) => string | undefined;
  readonly format: (paths: readonly string[]) => string | undefined;
};
