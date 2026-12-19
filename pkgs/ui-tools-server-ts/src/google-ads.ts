import { escape, type Request } from './operation';

type Ads = Request<'google-ads'>;
function link(url: string, label: string) {
  return `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>`;
}
function input(data: Ads, name: string, label: string, pattern: string) {
  const hint =
    name === 'ADSENSE_CLIENT_ID'
      ? 'pub-XXXXXXXXXXXXXXXX'
      : 'ca-app-pub-XXXXXXXXXXXXXXXX' +
        (name.endsWith('_UNIT') ? '/' : '~') +
        'XXXXXXXXXX';
  const id = 'hint-' + name;
  return `<label>${label}<input name="${name}" value="${escape(data.values[name] ?? '')}" pattern="${pattern}" maxlength="40" placeholder="${hint}" spellcheck="false" autocapitalize="off" aria-describedby="${id}"><small id="${id}">Use ${hint} with digits in place of X.</small></label>`;
}
function platform(data: Ads, os: 'Android' | 'iOS', app: string) {
  const prefix = 'ADMOB_' + os.toUpperCase();
  const store =
    os === 'Android'
      ? link(
          'https://play.google.com/store/apps/details?id=' +
            encodeURIComponent(app),
          'Check Play listing'
        )
      : link('https://appstoreconnect.apple.com/apps', 'App Store Connect');
  const base = 'ca-app-pub-(?!3940256099942544)[0-9]{16}';
  return `<fieldset><legend>${os} · ${escape(data.brand)}</legend>
 <p><code>${escape(app)}</code> · ${store}</p>
 ${input(data, prefix + '_APP_ID', 'App ID from App settings', base + '~[0-9]{10}')}
 ${input(data, prefix + '_UNIT', 'Rewarded ad unit ID', base + '/[0-9]{10}')}
 </fieldset>`;
}
function web(data: Ads) {
  const publisher = data.values['ADSENSE_CLIENT_ID']?.replace(/^ca-/, '');
  const sites =
    publisher && /^pub-\d{16}$/.test(publisher)
      ? 'https://www.google.com/adsense/new/u/0/' + publisher + '/sites'
      : 'https://www.google.com/adsense/start/';
  return `<h2>1. Check AdSense</h2>
 <p>Use your existing Gmail for both services. Open ${link(sites, 'AdSense sites')} or ${link('https://www.google.com/adsense/start/', 'sign in to AdSense')} and check the account under Account → Settings → Account information. Use the existing publisher if it belongs to you. Don’t create a duplicate account.</p>
 <p>In Sites, select or add <strong>${escape(data.domain)}</strong>. Choose ads.txt verification, compare ${link('https://' + data.domain + '/ads.txt', 'the public record')} and request review. If it’s missing, save your ID here first and publish the site separately.</p>
 ${input(data, 'ADSENSE_CLIENT_ID', 'AdSense publisher ID', '(ca-)?pub-[0-9]{16}')}
 <p>Once approved, ${link('https://support.google.com/adsense/answer/1705831', 'apply for H5 Games Ads')}. Describe optional ads for three extra matched games. Give your actual traffic figures. You can continue with mobile while waiting.</p>`;
}
function mobile(data: Ads) {
  return `<h2>2. Set up AdMob</h2>
 <p>${link('https://admob.google.com/', 'Open AdMob')}. Complete your account and payments on Google. Choose Individual if publishing personally. Under Apps, use an existing app or Add app for each platform. Choose unpublished if it isn’t listed yet.</p>
 <p>For each app open Ad units → Add ad unit → <strong>Rewarded</strong>. Reuse an existing matching unit or name it Extra Multiplayer Games. Set the amount to <strong>3</strong> and the item to <strong>games</strong> in lowercase.</p>
 ${platform(data, 'Android', data.android)}${platform(data, 'iOS', data.ios)}
 <h2>3. Verify delivery after release</h2>
 <p>Save the IDs below, then release the site and rebuild both native apps with their app IDs. Link each published store listing in AdMob. Set the developer website to <code>https://${escape(data.domain)}</code> and check ${link('https://' + data.domain + '/app-ads.txt', 'app-ads.txt')}. A missing file or API needs a site release before verification.</p>
 <p>For each rewarded unit open Advanced settings → ${link('https://support.google.com/admob/answer/9603226', 'Server-side verification')}. Use this callback and verify it after deployment.</p>
 <p><code>https://api.${escape(data.domain)}/api/rewards/callback</code></p>
 <p>Configure Google Privacy &amp; messaging and store disclosures. Use test devices to confirm a skipped ad earns nothing, a completed ad adds three starts across devices and a repeat adds nothing. Only Google can confirm account approval and actual delivery.</p>`;
}
function review(data: Ads) {
  return `<h2>Review GitHub changes</h2><table><thead><tr><th>Variable and scope</th><th>Current</th><th>Proposed</th></tr></thead><tbody>${data.changes?.map((c) => `<tr><td>${escape(c.name)}<br>${escape(c.scope)}</td><td>${escape(c.before || 'Unset')}</td><td>${escape(c.after)}</td></tr>`).join('')}</tbody></table>
 <p>These variables affect future builds and releases. Mobile unit IDs allow live offers after deployment. No build or deployment will run now.</p>
 <label><input required type="checkbox" name="confirmed">I checked the account, platform and changes for ${escape(data.repo)}.</label>
 <button name="save">Save and verify</button><button name="edit" formnovalidate>Edit IDs</button>`;
}
export function googleAds(data: Ads) {
  const header = `<p><strong>${escape(data.brand)}</strong> · ${link('https://github.com/' + data.repo + '/settings/variables/actions', data.repo)} · H5 is ${data.enabled ? 'enabled' : 'off'} in GitHub</p>`;
  const reset =
    '<button name="resume" formnovalidate>Reload GitHub and restore saved draft</button><details><summary>Settings changed elsewhere?</summary><button name="reload" formnovalidate>Discard draft and reload GitHub</button></details>';
  if (data.changes) return header + review(data) + reset;
  return (
    header +
    `<p>Only enter public IDs. You can save one platform at a time. Leave missing IDs blank. Save and return to Tools keeps your draft on this host.</p>
 ${web(data)}${mobile(data)}
 <h2>4. Choose web delivery</h2>
 <p>Web completions are reported by the device. They can be imitated, so web claims are limited to the first daily offer. Keep H5 off until approval and testing.</p>
 <label>H5 on the next release<select name="mode"><option value="keep">Keep current setting</option><option value="disable">Disable</option><option value="enable">Enable</option></select></label>
 <label><input name="approved" type="checkbox">For activation only, I confirm H5 approval, consent setup, seller verification and test ads.</label>
 <button>Review changes</button>${reset}`
  );
}
