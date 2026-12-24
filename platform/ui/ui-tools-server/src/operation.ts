export type ToolDocument =
  | { task: 'working'; message: string; path: string }
  | {
      task: 'outcome';
      state: 'done' | 'download' | 'failed' | 'continue';
      content: ToolContent;
      warnings: readonly string[];
    }
  | ToolView
  | { task: 'operation'; title: string; body: ToolView };
export type ToolView =
  | ToolContent
  | { task: 'repository'; brand: string; repo: string; operation: ToolContent };
export type ToolContent =
  | {
      task: 'google-ads';
      repo: string;
      brand: string;
      domain: string;
      android: string;
      ios: string;
      values: Record<string, string>;
      enabled: boolean;
      changes?: readonly {
        name: string;
        scope: string;
        before: string;
        after: string;
      }[];
    }
  | string
  | {
      task: 'report';
      subject:
        | 'alerts'
        | 'billing'
        | 'feedback'
        | 'stats'
        | 'dependencies'
        | 'cache';
    }
  | { task: 'summary'; description: string }
  | { task: 'trace'; operations: readonly string[] }
  | {
      task: 'inspection';
      reports: readonly { name: string; description: string }[];
    }
  | { task: 'count-lines' }
  | { task: 'line-totals'; text: string }
  | {
      task: 'release-directory';
      choices: readonly {
        id: string;
        title: string;
        description: string;
        paused: boolean;
      }[];
    }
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
  | { fingerprint?: string; task: 'app-links'; packageId: string }
  | {
      backup?: boolean;
      key?: string;
      project?: string;
      brand?: string;
      task: 'android';
      packageId: string;
      namespace: string;
    }
  | {
      task: 'android-result';
      packageId: string;
      email: string;
      hasBundle: boolean;
    }
  | { team?: string; task: 'reuse-signing' }
  | {
      team?: string;
      invalidBundle?: boolean;
      task: 'identify-team';
      bundle: string;
    }
  | {
      issuer?: string;
      keyId?: string;
      checkpoint?: { step: string; bundle: string };
      task: 'check-credentials';
      attachment?: { name: string; revision: string };
      uploadError?: string;
      team: string;
      brand: string;
    }
  | {
      registered?: boolean;
      missing?: readonly string[];
      brand?: string;
      checkpoint?: { step: string; bundle: string };
      task: 'confirm-registration';
      team: string;
      owner: string;
      evidence: string;
      bundle: string;
    }
  | {
      checkpoint?: { step: string; bundle: string };
      task: 'register-app';
      brand: string;
      bundle: string;
    }
  | {
      sign?: string;
      group?: string;
      checkpoint?: { step: string; bundle: string };
      task: 'sign';
      attachment?: { name: string; revision: string };
      uploadError?: string;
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
