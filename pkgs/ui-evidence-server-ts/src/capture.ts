import type { Page } from '@playwright/test';

export async function caption(page: Page, text: string): Promise<void> {
  await page.evaluate((words) => {
    let note = document.getElementById('evidence-caption');
    if (!note) {
      note = document.createElement('div');
      note.id = 'evidence-caption';
      note.setAttribute(
        'style',
        'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;border-radius:999px;background:#000c;color:#fff;font:600 14px system-ui;pointer-events:none'
      );
      document.body.append(note);
    }
    note.textContent = words;
  }, text);
}

const RETHEME: Readonly<Record<string, string>> = {
  '--ui-color-primary': '#1FB57A',
  '--ui-color-primary-top': '#3DDBA4',
  '--ui-color-primary-face': '#22B07A',
  '--ui-color-primary-deep': '#137A55',
  '--ui-color-primary-lip': '#0B5A3E',
  '--ui-color-primary-glow': '#7FF0C6',
  '--ui-color-amber': '#FF7AB6',
  '--ui-color-amber-top': '#FF9CCB',
  '--ui-color-amber-bottom': '#F0559C',
  '--ui-color-amber-lip': '#B32D6C',
};

export async function retheme(page: Page, on: boolean): Promise<void> {
  await page.evaluate(
    ([vars, apply]) => {
      for (const [name, value] of Object.entries(vars)) {
        if (apply) document.documentElement.style.setProperty(name, value);
        else document.documentElement.style.removeProperty(name);
      }
    },
    [RETHEME, on] as const
  );
}
