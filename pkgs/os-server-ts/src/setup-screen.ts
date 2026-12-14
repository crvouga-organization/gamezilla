type Team = { team: string; bundle: string };
export type Screen = {
  attachment?: { name: string; revision: string };
  uploadError?: string;
  brand?: string;
  repo?: string;
  fields?: string;
} & (
  | { step: 'menu'; tools: { id: string; title: string; resume: boolean }[] }
  | { step: 'connect'; task: string }
  | { step: 'reuse'; team: string }
  | (Team &
      (
        | { step: 'team' }
        | { step: 'key'; issuer: string; keyId: string; checkpoint: string }
        | {
            step: 'review';
            owner: string;
            evidence: string;
            action: string;
            ready: boolean;
          }
        | { step: 'record' }
        | {
            step: 'sign';
            owner: string;
            id: string;
            backup: boolean;
            sign: string;
            group: string;
            settings: string[];
          }
      ))
  | { step: 'links'; packageId: string; fingerprint: string }
  | {
      step: 'android';
      packageId: string;
      backup: boolean;
      key: string;
      project: string;
    }
  | { step: 'progress'; path: string }
  | { step: 'result'; download?: string; links?: Record<string, string> }
);
