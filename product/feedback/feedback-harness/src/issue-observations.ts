// @io-wall-ok platform
import {
  EXAMPLE_ACCOUNT,
  EXAMPLE_TROUBLE,
  EXAMPLE_VERSION,
} from './example-app';
import type { FeedbackReportingWorld as World } from './report-world';

function under(issue: string, heading: string): string {
  const from = issue.indexOf(heading);
  if (from < 0) return '';
  return /`{3,}\w*\n([\s\S]*?)\n`{3,}/.exec(issue.slice(from))?.[1] ?? '';
}

function aboutIn(issue: string): string | null {
  if (issue.includes('**About** nothing in particular')) return null;
  return /\nName `([^`]*)`/.exec(issue)?.[1] ?? '';
}

const describedIn = (issue: string): string =>
  under(issue, '**What happened**');

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return {};
  return Object.fromEntries(Object.entries(value));
}

export const readTeamBugReportCount = async (world: World) =>
  (await world.app.team.received()).length;

export const readTeamBugReportsSaying = async (
  world: World,
  description: string
) =>
  (await world.app.team.received()).filter(
    (received) => describedIn(received.issue) === description
  ).length;

function sentBy(issue: string) {
  const said = /\*\*Sent by\*\* (.*)/.exec(issue)?.[1] ?? '';
  return {
    guest: said === 'a guest',
    account: /^account `(.*)`$/.exec(said)?.[1] ?? null,
  };
}

export const readTeamBugReport = async (world: World) => {
  const newest = (await world.app.team.received()).at(-1);
  if (!newest) return null;
  const { report, issue } = newest;
  const ledUpTo = under(issue, 'What led up to it');
  const details = recordOf(JSON.parse(under(issue, 'Device and app') || '{}'));
  const sender = sentBy(issue);
  return {
    description: describedIn(issue),
    about: aboutIn(issue),
    screenshots: (issue.match(/!\[Screenshot \d+\]/g) ?? []).length,
    attachments: (issue.match(/^- \[.*\]\(.*\/attachments\/\d+\)/gm) ?? [])
      .length,
    ledUpTo,
    showsTrouble: ledUpTo.includes(EXAMPLE_TROUBLE),
    namesDevice:
      recordOf(details['device'])['agent'] === window.navigator.userAgent,
    namesVersion: recordOf(details['app'])['version'] === EXAMPLE_VERSION,
    fromGuest: sender.guest,
    namesAccount: sender.account === EXAMPLE_ACCOUNT,
    everything: `${issue}\n${JSON.stringify(report)}`,
  };
};
