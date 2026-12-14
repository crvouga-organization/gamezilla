export type ToolDocument =
  | ToolView
  | { task: 'operation'; title: string; body: ToolView };
export type ToolView =
  | ToolContent
  | { task: 'repository'; brand: string; repo: string; operation: ToolContent };
export type ToolContent =
  | string
  | {
      task: 'directory';
      groups: readonly {
        name: string;
        choices: readonly { id: string; label: string }[];
      }[];
    }
  | { task: 'problem' | 'notice'; message: string }
  | { task: 'download'; via: 'submit'; csrf: string }
  | { task: 'download'; via: 'session'; path: string }
  | { task: 'result'; text: string }
  | { task: 'database'; port: number }
  | { task: 'query-result'; output: string }
  | { task: 'simulators'; devices: readonly { id: string; name: string }[] }
  | { task: 'workflows'; repo: string; finished: boolean }
  | { task: 'workspace-access' }
  | {
      task: 'configure-secrets';
      repo: string;
      environment: string;
      entries: readonly { name: string; managed: boolean; hint: string }[];
      requested: boolean;
    }
  | { task: 'rotate-token'; team: string; token: string }
  | { task: 'connect-repository'; testFlight: boolean }
  | { task: 'app-links'; packageId: string }
  | { task: 'android'; packageId: string; namespace: string }
  | {
      task: 'android-result';
      packageId: string;
      email: string;
      hasBundle: boolean;
    }
  | { task: 'reuse-signing' }
  | { task: 'identify-team'; bundle: string }
  | { task: 'check-credentials'; team: string; brand: string }
  | {
      task: 'confirm-registration';
      team: string;
      owner: string;
      evidence: string;
      bundle: string;
    }
  | { task: 'register-app'; brand: string; bundle: string }
  | {
      task: 'sign';
      brand: string;
      bundle: string;
      appId: string;
      saved: boolean;
      owner: string;
      variables: readonly string[];
      secrets: readonly string[];
    }
  | {
      task: 'distribution';
      result: 'requested' | 'unconfirmed' | 'skipped';
      repo: string;
      signing:
        | { source: 'existing' }
        | { source: 'verified'; invitation: string; appId: string };
    }
  | { task: 'execute'; label: string };
export const escape = (value: string): string => Bun.escapeHTML(value);
export type Request<K extends Exclude<ToolContent, string>['task']> = Extract<
  ToolContent,
  { task: K }
>;
