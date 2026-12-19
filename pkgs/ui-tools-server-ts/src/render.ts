import { appleSetup, distribution } from './apple';
import {
  database,
  queryResult,
  rotation,
  secrets,
  simulators,
  workflows,
  workspaceAccess,
} from './development';
import { googleAds } from './google-ads';
import { androidResult, androidSetup, appLinks, connection } from './mobile';
import {
  escape,
  type Request,
  type ToolContent,
  type ToolDocument,
  type ToolView,
} from './operation';
import { renderSafe } from './report';
import { workspaceReport } from './workspace';

function directory(data: Request<'directory'>) {
  return (
    '<p>Choose one tool. This private session closes when you finish or cancel.</p>' +
    data.groups
      .map(
        (group) =>
          '<section><h2>' +
          escape(group.name) +
          '</h2><ul>' +
          group.choices
            .map(
              (choice) =>
                '<li><button name="tool" value="' +
                escape(choice.id) +
                '">' +
                escape(choice.label) +
                '</button></li>'
            )
            .join('') +
          '</ul></section>'
      )
      .join('')
  );
}
function bundle(data: Request<'download'>) {
  return data.via === 'submit'
    ? '<form method="post" enctype="multipart/form-data"><input type="hidden" name="_csrf" value="' +
        escape(data.csrf) +
        '"><button name="_download" value="yes">Download signed bundle within two minutes</button></form>'
    : '<p><a href="/s/' +
        encodeURIComponent(data.path.slice(3)) +
        '/bundle">Download signed bundle within two minutes</a></p>';
}

export function render(data: ToolDocument): string {
  if (typeof data !== 'string' && data.task === 'outcome') {
    const status = {
      failed:
        '<p role="alert"><strong>Action required.</strong> Review the result below before retrying.</p>',
      download:
        '<p role="status"><strong>Completed.</strong> Your download is ready.</p>',
      done: '<p role="status"><strong>Completed.</strong> This session has ended.</p>',
      continue: '',
    };
    return (
      status[data.state] +
      taskBody(data.content) +
      data.warnings
        .map((text) => '<p role="alert">' + escape(text) + '</p>')
        .join('')
    );
  }
  if (typeof data !== 'string' && data.task === 'working') {
    if (!/^\/s\/[0-9a-f]{24}$/.test(data.path))
      throw new Error('Invalid setup session path');
    return (
      '<section role="status"><strong>In progress</strong><progress aria-label="Working"></progress>' +
      escape(data.message) +
      ' This page updates automatically. Please wait.</section><a href="' +
      data.path +
      '">Check status</a>'
    );
  }
  if (typeof data !== 'string' && data.task === 'operation')
    return '<h2>' + escape(data.title) + '</h2>' + operation(data.body);
  return operation(data);
}
function operation(data: ToolView): string {
  if (typeof data === 'string' || data.task !== 'repository')
    return taskBody(data);
  return (
    '<p>' +
    escape(data.brand) +
    ' · <a target="_blank" href="https://github.com/' +
    escape(data.repo) +
    '">' +
    escape(data.repo) +
    '</a></p>' +
    taskBody(data.operation) +
    '<p><small>Continue or save to keep setup fields on this host. Apple signing files are encrypted on this host. Passwords, tokens and approvals are never saved.</small></p><button name="_disconnect" value="yes" formnovalidate>Change connection</button>'
  );
}
function taskBody(data: ToolContent): string {
  if (typeof data === 'string')
    return data ? '<p>' + escape(data) + '</p>' : '';
  switch (data.task) {
    case 'summary':
    case 'inspection':
    case 'report':
    case 'trace':
    case 'count-lines':
    case 'line-totals':
    case 'release-directory':
      return workspaceReport(data);
    default:
      return standard(data);
  }
}
function standard(
  data: Exclude<ToolContent, string | Parameters<typeof workspaceReport>[0]>
) {
  switch (data.task) {
    case 'directory':
      return directory(data);
    case 'execute':
      return '<button>' + escape(data.label) + '</button>';
    case 'problem':
      return '<article role="alert">' + escape(data.message) + '</article>';
    case 'notice':
      return '<p role="status">' + escape(data.message) + '</p>';
    case 'download':
      return bundle(data);
    case 'result':
      return renderSafe(data.text);

    default:
      return workspace(data);
  }
}
type Workspace = Exclude<
  ToolContent,
  | string
  | {
      task:
        | 'problem'
        | 'notice'
        | 'download'
        | 'result'
        | 'directory'
        | 'summary'
        | 'inspection'
        | 'report'
        | 'trace'
        | 'count-lines'
        | 'line-totals'
        | 'release-directory'
        | 'execute';
    }
>;
function workspace(data: Workspace): string {
  switch (data.task) {
    case 'google-ads':
      return googleAds(data);
    case 'database':
      return database(data);
    case 'query-result':
      return queryResult(data.output);
    case 'simulators':
      return simulators(data);
    case 'workflows':
      return workflows(data);
    case 'workspace-access':
      return workspaceAccess();
    case 'configure-secrets':
      return secrets(data);
    case 'rotate-token':
      return rotation(data);
    case 'connect-repository':
      return connection(data);

    default:
      return releaseSetup(data);
  }
}
type Release = Exclude<
  Workspace,
  {
    task:
      | 'google-ads'
      | 'database'
      | 'query-result'
      | 'simulators'
      | 'workflows'
      | 'workspace-access'
      | 'configure-secrets'
      | 'rotate-token'
      | 'connect-repository';
  }
>;
function releaseSetup(data: Release) {
  switch (data.task) {
    case 'app-links':
      return appLinks(data);
    case 'android':
      return androidSetup(data);
    case 'android-result':
      return androidResult(data);
    case 'distribution':
      return distribution(data);

    default:
      return appleSetup(data);
  }
}
