import { escape, type Request } from './operation';
import { renderSafe } from './report';

const packageField = (required = false) =>
  '<label>Workspace package<small>Copy the name from the package manifest. Example <code>@platform/os-server</code></small><input ' +
  (required ? 'required ' : '') +
  'name="pkg" pattern="@(?:product|platform|apps)/[a-z0-9\\x2d]+" title="Use the full scoped package name, such as @platform/os-server" placeholder="@platform/os-server"></label>';
function filters(subject: Request<'report'>['subject']) {
  switch (subject) {
    case 'cache':
      return packageField(true);
    case 'alerts':
      return '<label>Environment<select name="env"><option value="">All environments</option><option value="prd">Production</option><option value="dev">Development</option></select></label>';
    case 'billing':
      return '<p>Choose a start and a later end time in UTC. Leave the cursor blank for the first 100 results. To continue, paste the cursor from the previous page.</p><label>From UTC<input name="from" type="datetime-local" required></label><label>Until UTC<input name="until" type="datetime-local" required></label><label>Optional previous page cursor<input name="cursor" pattern="[a-zA-Z0-9_\\x2d]{1,100}" title="Use up to 100 letters, digits, underscores or hyphens"></label>';
    case 'feedback':
      return '<label>Report ID<input name="id" pattern="[a-zA-Z0-9\\x2d]{1,100}" title="Use up to 100 letters, digits or hyphens" placeholder="Leave blank to list reports"></label>';
    case 'stats':
      return '<label>Days<input type="number" min="1" max="30" name="days" value="7" required></label><label><input type="checkbox" name="online">Include GitHub history using API quota</label>';
    case 'dependencies':
      return (
        packageField() +
        '<label>Scope<select name="scope"><option value="src">Source imports</option><option value="declared">Declared dependencies</option><option value="all">All imports</option></select></label><p>Leave the package blank for a workspace summary.</p>'
      );
  }
}
export function workspaceReport(
  data: Request<
    | 'report'
    | 'summary'
    | 'inspection'
    | 'trace'
    | 'count-lines'
    | 'line-totals'
    | 'release-directory'
  >
) {
  switch (data.task) {
    case 'report':
      return filters(data.subject) + '<button>View report</button>';
    case 'summary':
      return (
        '<p>' + escape(data.description) + '</p><button>View report</button>'
      );
    case 'count-lines':
      return '<p>Count lines by language with cloc, or physical lines by extension when cloc is unavailable.</p><button>Count lines</button>';
    case 'trace':
      return (
        '<p>For recent activity, keep <strong>last</strong> and click Search. For a specific event, choose a query and fill in the matching fields.</p><label>Query<select name="operation">' +
        data.operations
          .map((op) => '<option>' + escape(op) + '</option>')
          .join('') +
        '</select></label><label>Identifier, search term, person, test or service<input name="identifier" maxlength="160"></label><label>Span ID or comparison trace ID<small>Only for span or diff. Enter the first trace ID above.</small><input name="second"></label><label>Time for person or user<small>Required for person. Example <code>7pm MST</code></small><input name="time" placeholder="7pm MST"></label><label>Optional time window<small>Examples <code>30m</code> or <code>1h</code></small><input name="duration" pattern="[1-9][0-9]{0,3}[smhd]" title="Use 1 to 9999 followed by s, m, h or d" placeholder="30m"></label><label><input type="checkbox" name="errors">Only errors for latest activity</label><label><input type="checkbox" name="prod">Use production traces</label><p>Platform queries always use the configured Cloudflare account.</p><button>Search</button>'
      );
    case 'line-totals':
      return (
        '<p>Physical lines by extension, including blanks and comments.</p>' +
        renderSafe(data.text)
      );
    case 'inspection':
      return data.reports.length
        ? '<label>Read-only report<select name="report">' +
            data.reports
              .map(
                (q) =>
                  '<option value="' +
                  escape(q.name) +
                  '">' +
                  escape(q.description) +
                  '</option>'
              )
              .join('') +
            '</select></label><button>Run report</button>'
        : '<p>No connections available. Configure DATABASE_URL or S3 credentials on the host.</p>';
    case 'release-directory':
      return releaseDirectory(data);
  }
}

function releaseDirectory(data: Request<'release-directory'>) {
  return (
    '<section><h2>Mobile releases and ads</h2><p>Choose a task. Connect to GitHub to restore saved progress on this host.</p><ul>' +
    data.choices
      .map(
        (item) =>
          '<li><button name="tool" value="' +
          escape(item.id) +
          '"><strong>' +
          escape(item.title) +
          '</strong>' +
          (item.paused ? ' · Resume' : '') +
          '<small>' +
          escape(item.description) +
          '</small></button></li>'
      )
      .join('') +
    '</ul></section><small>Finishing a task or cancelling closes this private session. Saved drafts remain on this host.</small>'
  );
}
