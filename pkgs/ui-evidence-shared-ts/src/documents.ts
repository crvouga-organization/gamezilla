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
    'play.html': playLanding(brand.name, brand.domain),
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
<li>Review the consequences, verify your sign-in again if asked, and choose <strong>Confirm permanent deletion</strong>. Keep your deletion receipt.</li></ol>
<p>If you cannot sign in or used a guest account, send a deletion request to <a href="${privacy}">${privacy.replace(/^mailto:/, '')}</a>. Include the app name and enough information to identify your account. We may need to verify ownership. Never send passwords or sign-in codes.</p>
<h2>What happens to your data</h2>
<p>Deletion permanently ends account access. The following retention rules apply to your account, profile, saved progress and other personal data.</p>
${sections([content.retention])}`
    ),
  };
}

function playLanding(brandName: string, domain: string): string {
  const name = escapeText(brandName);
  const origin = escapeText(`https://www.${domain}`);
  const description =
    'Can you find the winning move? Try three tic-tac-toe puzzles in your browser. No account or download required.';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Find the winning move · ${name}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${origin}/play">
<meta property="og:type" content="website">
<meta property="og:title" content="Find the winning move · ${name}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${origin}/play">
<meta property="og:image" content="${origin}/pwa/manifest-icon-512.maskable.png">
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f4e9;color:#172e25;overflow-wrap:anywhere;font:1rem/1.55 system-ui,sans-serif}
main,footer{width:min(100% - min(2.75rem,12vw),40rem);margin:auto}
main{padding:clamp(2rem,8vh,6rem) 0 2rem}
header{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;font-weight:750;font-size:1.375rem}
img{border-radius:25%}
h1{font-size:clamp(2.6rem,8vw,5rem);letter-spacing:-.05em;line-height:1.02;margin:.65em 0 .4em}
p{max-width:46ch;font-size:1.15rem}
a{color:inherit;text-underline-offset:.22em}
a:focus-visible,summary:focus-visible{outline:3px solid #934400;outline-offset:4px}
section{border-top:1px solid #a3afa3;margin:1.75rem 0}
table{border-collapse:separate;border-spacing:.25rem;margin:0 auto 1rem;width:min(100%,18rem);table-layout:fixed}
td{text-align:center;font:700 1.6rem/1 system-ui;border-radius:.6rem;background:#fffdf6;height:4.5rem;color:#724219}
td[data-mark=X]{background:#174f36;color:white}
td[data-mark=O]{background:#fed790;color:#522b00}
summary{padding:.85rem 1rem;cursor:pointer;font-weight:bold;background:#e2e8d9;border-radius:.6rem}
@media (forced-colors:active){td,summary{border:1px solid CanvasText}}
details{margin:.5rem 0}
aside{max-width:54ch}
footer{border-top:1px solid #a3afa3;padding:1rem 0 2rem}
nav{display:flex;flex-wrap:wrap;gap:0 1.5rem}nav a{padding:.75rem 0}
</style></head><body>
<main><header><img src="/pwa/favicon-196.png" width="52" height="52" alt="">${name}</header>
<h1>Find the winning move</h1>
<p>You’re X. Pick an empty square to make three Xs in a row, across, down or diagonally. Tap a number below each board to check your move.</p>
${puzzle(1, 'XX.OO....', 3, 'The top row is now all Xs.')}
${puzzle(2, 'OX..X...O', 8, 'You filled the middle column.')}
${puzzle(3, 'O.X.XO...', 7, 'You completed the diagonal from top right to bottom left.')}
<p><a href="/local-chess">Play chess on this device →</a></p>
<aside>These puzzles run on this page. Your moves stay here. No account, chat or purchases. Parents and guardians can read about the separate online game service below.</aside>
</main><footer><nav><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a><a href="/delete-account">Delete account</a></nav></footer>
</body></html>`;
}

function puzzle(
  round: number,
  board: string,
  win: number,
  explanation: string
): string {
  const cells = Array.from(board, (mark, index) =>
    mark === '.'
      ? `<td>${index + 1}</td>`
      : `<td data-mark="${mark}">${mark}</td>`
  );
  const rows = [0, 3, 6]
    .map((start) => `<tr>${cells.slice(start, start + 3).join('')}</tr>`)
    .join('');
  const moves = Array.from(board, (mark, index) => {
    if (mark !== '.') return '';
    const move = index + 1;
    const answer =
      move === win
        ? `You win! ${explanation}`
        : 'Try again. Look for two Xs in the same line.';
    return `<details name="round-${round}"><summary>Square ${move}</summary><p>${answer}</p></details>`;
  }).join('');
  return `<section><h2>Round ${round} of 3</h2><table aria-label="Round ${round}, squares numbered one to nine from top left"><tbody>${rows}</tbody></table>${moves}</section>`;
}
