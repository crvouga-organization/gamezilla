import {test,expect} from '../../../storybook/browser-test';
import {resolve} from 'node:path';
const dir='/tmp/aa50-proof/';
test('collect comparison',async({page})=>{
test.setTimeout(90000);
for(const [id,width,height,name] of [
['screens-friends-user--request-sent',1440,900,'profile'],
['screens-friends-user--request-sent',320,740,'profile-phone'],
['screens-games-word-tiles-board--opening',320,740,'tiles-phone'],
['screens-games-word-tiles-board--two-player-match',1440,900,'tiles-desktop'],
['screens-puzzles-stage--wrong-move&args=ratingChange:unrated;elapsedMs:160000',1440,900,'chess'],
['screens-games-word-tiles-board--your-turn',844,390,'tiles'],
['screens-shell-account-menu--open-long-identity',844,390,'menu'],
['screens-puzzles-stage--wrong-move&args=ratingChange:unrated;elapsedMs:160000',320,568,'phone']
] as const){
await page.setViewportSize({width,height});
for(const [source,suffix] of [['aa50-baseline','before'],['storybook','after']]){
await page.route('**/*',route=>route.fulfill({path:resolve('.cache',source,'.'+new URL(route.request().url()).pathname)}));
await page.goto('/iframe.html?id='+id+'&viewMode=story&globals=theme:dark');
await page.waitForSelector('[data-story-error],[data-story-ready]',{state:'attached'});
console.log(name,suffix,(await page.locator('#storybook-root').getAttribute('data-story-error'))?.slice(0,180));
await page.evaluate(()=>document.fonts.ready);
await page.waitForTimeout(350);
await page.screenshot({path:dir+name+'-'+suffix+'.png'});
await page.unrouteAll();
}
}
});
test.use({video:{mode:'on',size:{width:320,height:720}},viewport:{width:320,height:720}});
test('capture transition',async({page})=>{
await page.goto('/iframe.html?id=components-inputs-button--narrow-actions&viewMode=story&globals=theme:dark');
await expect(page.locator('#storybook-root')).toHaveAttribute('data-story-ready','true');
await page.evaluate(()=>document.fonts.ready);
await page.waitForTimeout(1200);
const controls=page.locator('#storybook-root button,#storybook-root .badge');
const boxes=()=>controls.evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
const before=await boxes();
for(const name of ['Toggle loading','All participants','Toggle loading','Team members']){
await page.getByText(name,{exact:true}).click();
await page.waitForTimeout(1350);
expect(await boxes()).toEqual(before);
}
const video=page.video();await page.close();await video?.saveAs(dir+'controls.webm');
});
