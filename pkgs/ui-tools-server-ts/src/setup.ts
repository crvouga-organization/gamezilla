import { escape, type ToolDocument } from './operation';
import { render } from './render';

export type { ToolContent, ToolDocument, ToolView } from './operation';

const styles = `
  :root { color-scheme: light dark; font: 100%/1.5 system-ui, sans-serif; --error: light-dark(firebrick, salmon) }
  * { box-sizing: border-box }
  body { margin: auto; max-width: 52rem; padding: 1rem; overflow-wrap: anywhere }
  h1, h2, h3, h4 { line-height: 1.2; margin: 1.25em 0 .5em }
  section ul { list-style: none; padding: 0; display: grid; gap: .5rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)) }
  section button { width: 100%; height: 100%; margin: 0; text-align: start }
  label, details, fieldset { display: block; margin-block: 1rem }
  fieldset { min-width: 0 }
  button, input, select, textarea { font: inherit; max-width: 100%; min-block-size: 2.75rem; padding: .6rem; border: 1px solid GrayText; border-radius: .35rem }
  input:not([type=checkbox], [type=radio], [type=hidden]), select, textarea { display: block; width: 100%; margin-top: .25rem }
  input:is([type=checkbox], [type=radio]) { margin-inline: 0 .5rem }
  summary { min-block-size: 2.75rem; padding-block: .5rem }
  button, summary { cursor: pointer; font-weight: 600 }
  button { margin: .25rem .25rem .25rem 0; padding-inline: 1rem }
  button:not([name]) { color: Canvas; background: CanvasText }
  button:hover, summary:hover { text-decoration: underline }
  :focus-visible { outline: 2px solid LinkText; outline-offset: 2px }
  :is(input, select, textarea):is(:user-invalid, :focus:invalid) { outline: 2px solid var(--error) }
  [role=alert], input:focus:invalid + small { color: var(--error); font-weight: bold }
  [role=alert] { border-inline-start: .25rem solid; padding-inline: 1rem }
  progress {display:block;max-width:100%} section button small{display:block} button[name="_menu"]{background:ButtonFace;color:ButtonText} input[type="file"]{min-width:0}
  pre { overflow: auto; padding: .75rem; background: ButtonFace; color: ButtonText }
  table { width: 100%; border-collapse: collapse; table-layout: fixed }
  th, td { padding: .5rem; text-align: start; vertical-align: top; border-bottom: 1px solid GrayText }
`;

function liveChecks(path: string | undefined) {
  return path && /^\/s\/[0-9a-f]{24}\/status$/.test(path)
    ? `<h2>Live production checks</h2><small>Refreshes every 30 seconds against the saved IDs. Changes need a separate release.</small><iframe title="Live production checks" style="width:100%;height:13rem;border:1px solid GrayText;margin-top:.5rem" src="${path}"></iframe>`
    : '';
}

export function renderToolDocument(request: {
  repeated?: boolean;
  title: string;
  message: ToolDocument;
  operation?: ToolDocument | undefined;
  session?:
    | {
        csrf: string;
        livePath?: string;
        action?: string;
        resumable?: boolean | undefined;
      }
    | undefined;
}): string {
  const { title, message, operation, session } = request;
  const csrf = session?.csrf ?? '';
  const action = session?.action ?? '';
  if (action !== '' && !/^\/s\/[0-9a-f]{24}$/.test(action))
    throw new Error('Invalid setup session path');
  const html =
    (request.repeated
      ? '<p role="status">This form was already submitted or changed. No action was repeated. The latest result is below.</p>'
      : '') +
    render(message) +
    liveChecks(session?.livePath) +
    (operation === undefined ? '' : render(operation)) +
    (session?.resumable
      ? '<button name="_menu" value="yes" formnovalidate>Save and return to Tools</button>'
      : '');
  const heading = escape(title);
  const form = `<form method="post" action="${escape(action)}" autocomplete="off" enctype="multipart/form-data"><input type="hidden" name="_csrf" value="${escape(csrf)}">`;
  const content = csrf
    ? `${form}${html}</form>${form}<button name="_cancel" value="yes">Cancel</button></form>`
    : html;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${heading}</title><style>${styles}</style></head>
    <body><main><h1>${heading}</h1>${content}</main></body></html>`;
}
