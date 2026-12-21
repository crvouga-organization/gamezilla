function decorativeMark(markSvg: string): string {
  return markSvg.replace(
    /^<svg\b/,
    '<svg aria-hidden="true" focusable="false"'
  );
}

export function identityArtwork(
  data:
    | { usage: 'named'; name: string; mark: string }
    | { usage: 'decorative'; mark: string }
) {
  if (data.usage === 'decorative') return decorativeMark(data.mark);
  const title = data.name.replaceAll(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[character] ?? character
  );
  const opening = /<svg\b[^>]*>/.exec(data.mark);
  if (opening === null)
    throw new Error('Brand mark artwork has no opening <svg> tag');
  const at = opening.index + opening[0].length;
  const svg = data.mark;
  return `${svg.slice(0, at)}<title>${title}</title>${svg.slice(at)}\n`;
}

type PublicSection = {
  readonly heading: string;
  readonly paragraphs: readonly string[];
};

function escapeText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function sections(content: readonly PublicSection[]): string {
  return content
    .map(
      ({ heading, paragraphs }) =>
        `<h2>${escapeText(heading)}</h2>${paragraphs.map((paragraph) => `<p>${escapeText(paragraph)}</p>`).join('')}`
    )
    .join('');
}

export function renderPublicDocuments(
  brand: {
    readonly name: string;
    readonly domain: string;
    readonly securityContact: string;
  },
  content: {
    readonly privacyContact: string;
    readonly privacyDate: string;
    readonly termsDate: string;
    readonly privacy: readonly PublicSection[];
    readonly terms: readonly PublicSection[];
    readonly retention: PublicSection;
  }
): Record<string, string> {
  const name = escapeText(brand.name);
  const contact = escapeText(brand.securityContact);
  const privacy = escapeText(content.privacyContact);
  const link = `<a href="${contact}">${contact.replace(/^mailto:/, '')}</a>`;
  const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${name}</title>
<style>
:root{color-scheme:light dark;font:100%/1.6 system-ui,sans-serif}
body{max-width:68ch;margin:auto;padding:1.5rem;overflow-wrap:anywhere}
h1,h2{line-height:1.2;margin-top:1.5em}nav{display:flex;flex-wrap:wrap;gap:1rem}
a{text-underline-offset:.2em}footer{margin-top:2rem;border-top:1px solid;padding-block:1rem}
</style></head>
<body><header><a href="/">${name}</a></header>
<main><h1>${title}</h1>${body}<h2>Contact</h2>
<p>For privacy requests, contact <a href="${privacy}">${privacy.replace(/^mailto:/, '')}</a>. For other questions or if you cannot reach us there, contact ${link}.</p></main>
<footer><nav><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a>
<a href="/delete-account">Delete account</a><a href="/more/account">Open Account</a></nav></footer></body></html>`;
  return {
    'privacy.html': page(
      'Privacy Policy',
      `<p>${escapeText(content.privacyDate)}</p>${sections(content.privacy)}`
    ),
    'terms.html': page(
      'Terms of Service',
      `<p>${escapeText(content.termsDate)}</p>${sections(content.terms)}`
    ),
    'delete-account.html': page(
      `Delete your ${name} account`,
      `
<p>You can request deletion here without installing the app. Opening this page does not delete anything.</p>
<ol><li><a href="/more/account">Open Account</a> in your browser and sign in to the account you want to delete.</li>
<li>Choose <strong>Delete account</strong>. Export a copy of your data first if you want to keep it.</li>
<li>In <strong>Confirm permanent deletion</strong>, review the consequences, verify your sign-in again if asked, and choose <strong>Delete account</strong>. Keep your deletion receipt.</li></ol>
<p>If you cannot sign in or used a guest account, send a deletion request to <a href="${privacy}">${privacy.replace(/^mailto:/, '')}</a>. Include the app name and enough information to identify your account. We may need to verify ownership. Never send passwords or sign-in codes.</p>
<h2>What happens to your data</h2>
<p>Deletion permanently ends account access. The following retention rules apply to your account, profile, saved progress and other personal data.</p>
${sections([content.retention])}`
    ),
  };
}
