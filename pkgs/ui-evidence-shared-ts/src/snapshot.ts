export const MULTI_APP_ACTOR_FRAME = {
  width: 390,
  height: 844,
} as const;

export type SerializeDomHtmlOptions = {
  readonly stylesheetHref?: string | undefined;
};

const SNAPSHOT_BG = 'hsla(240, 5%, 4%, 1)';
const SNAPSHOT_FG = 'hsla(0, 0%, 98%, 1)';
const BODY_FONT =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FRAME_W = MULTI_APP_ACTOR_FRAME.width;
const FRAME_H = MULTI_APP_ACTOR_FRAME.height;

const SNAPSHOT_SHELL_CSS = [
  `html,body{width:${FRAME_W}px;height:${FRAME_H}px;margin:0;padding:0;overflow:hidden;position:relative;color-scheme:dark;background:${SNAPSHOT_BG};color:${SNAPSHOT_FG};font-family:${BODY_FONT};}`,
  '*{box-sizing:border-box;-webkit-user-select:none;user-select:none;}',
  "input,textarea,[contenteditable='true']{-webkit-user-select:text;user-select:text;}",
  `.dom-root{width:${FRAME_W}px;height:${FRAME_H}px;display:flex;flex-direction:column;flex:1;min-height:100%;box-sizing:border-box;overflow:hidden;position:relative;}`,
  'input,textarea,button,select{font:inherit;color:inherit;}',
].join('');

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function serializeDomHtml(
  nodes: readonly Element[],
  options: SerializeDomHtmlOptions = {}
): string {
  const body = nodes.map((node) => node.outerHTML).join('');
  const styleBlock =
    options.stylesheetHref !== undefined
      ? `<link rel="stylesheet" href="${escapeAttr(options.stylesheetHref)}" />`
      : `<style>${SNAPSHOT_SHELL_CSS}</style>`;
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="color-scheme" content="dark" />',
    '<title>UI snapshot</title>',
    styleBlock,
    '</head>',
    `<body><div class="dom-root">${body}</div></body>`,
    '</html>',
  ].join('');
}

export function captivePortal() {
  return (
    '<!doctype html><html><head><title>Sign in to Wi-Fi</title></head>' +
    '<body><form action="/login"><button>Connect</button></form></body></html>'
  );
}
