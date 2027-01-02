import {
  type BrowserContext,
  chromium,
  expect,
  type Page,
} from '@playwright/test';
import { isolated, type Stack } from '../../scripts/walkthroughs/environment';

function allowedOrigins({ web, api }: Stack) {
  const socket = new URL(api);
  socket.protocol = 'ws:';
  return new Set([web, api, socket.origin]);
}

async function recordNetwork(context: BrowserContext, stack: Stack) {
  const allowed = allowedOrigins(stack);
  const contacted = new Set<string>();
  const unexpected = new Set<string>();
  function record(raw: string) {
    const url = new URL(raw);
    if (url.protocol === 'blob:' || url.protocol === 'data:') return true;
    contacted.add(url.origin);
    if (allowed.has(url.origin)) return true;
    unexpected.add(url.origin);
    return false;
  }
  context.on('request', (req) => record(req.url()));
  context.on('page', (page) =>
    page.on('websocket', (socket) => record(socket.url()))
  );
  await context.route('**/*', (route) =>
    record(route.request().url()) ? route.continue() : route.abort()
  );
  await context.routeWebSocket(/.*/, (socket) => {
    if (record(socket.url())) socket.connectToServer();
    else void socket.close();
  });
  return { contacted, unexpected };
}

async function visit(page: Page, web: string) {
  await page.goto(web);
  await page.getByTestId('space-start').click();
  await page.getByTestId('space-mode-multiplayer').click();
  await expect(page.getByTestId('space-game-select')).toBeVisible();
  for (const [path, control] of [
    ['/search', 'search-input'],
    ['/notifications', 'permission-denial'],
    ['/profile', 'profile-display-username'],
    ['/profile/social-privacy', 'privacy-private-account'],
    ['/more', 'settings-account'],
  ] as const) {
    await page.goto(web + path);
    await expect(page.getByTestId(control)).toBeVisible();
  }
  await page.getByTestId('settings-account').click();
  await expect(page.getByText("You're playing as a guest")).toBeVisible();
  await page.goto(web + '/privacy');
  await expect(page.getByText('What we keep and why')).toBeVisible();
}

await isolated(async (stack) => {
  const browser = await chromium.launch();
  try {
    const probe = await browser.newContext();
    const guard = await recordNetwork(probe, stack);
    const blank = await probe.newPage();
    await blank.setContent(
      '<img alt="" src="https://unexpected.invalid/pixel">'
    );
    expect([...guard.unexpected]).toEqual(['https://unexpected.invalid']);
    await probe.close();

    const context = await browser.newContext();
    const { contacted, unexpected } = await recordNetwork(context, stack);
    try {
      await visit(await context.newPage(), stack.web);
    } finally {
      await context.close();
      expect([...unexpected]).toEqual([]);
    }
    expect(contacted.has(stack.web)).toBe(true);
    expect(contacted.has(stack.api)).toBe(true);
  } finally {
    await browser.close();
  }
});
