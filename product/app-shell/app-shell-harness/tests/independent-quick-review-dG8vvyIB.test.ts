import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { multiplayerView, waitingSearchCount, storedMultiplayerSnapshot } from '@product/game-matchmaking-harness/multiplayer-reads';
import { givenOpponentSearch, pairGameOpponents } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { openSpacesTab, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { controlHere, deviceControlStatus } from '@product/spaces-harness/space-device-control-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { partition, restartApp, restoreActorConnection, leaveApp, returnToApp, closeApp, refreshActorQueries, fallAsleep } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import { cancel, duringLaunch, fresh, noSearch, online, preferRated, searchOf, shareWithLaptop, staysWaiting, tap, VISIT_MS, waiting } from './quick-match-helpers';
const mutations = '/api/mutations';
const actor = async (s) => s.read(w=>w.actors.get('alice'));
const uiOf = async s=>s.read(actorUi, 'alice');
const dump = async (s, msg) => {
  const ui = await uiOf(s);
  const path = await (await actor(s)).currentPath();
  const html = (await ui.snapshotHtml())??'';
  const ids = Array.from(html.matchAll(/data-testid="([^"]+)"/g), x=>x[1]).filter(x=>/multiplayer|return-to|back|toast|game-choice|browse-game|game-mode|spaces-games|^space-(members|use-this)|(^|-)error/.test(x)).filter(x=>!/chess-square|board-cell|multiplayer-col|multiplayer-clock-mark/.test(x));
  const view = await s.read(multiplayerView, 'alice');
  const {search,game}=view;
  const counts=await s.read(waitingSearchCount);
  const note=[];
  for (const id of ['multiplayer-error','multiplayer-find','multiplayer-search-description','toast','multiplayer-new-opponent']) if(await ui.get(id).isVisible()) note.push(await ui.get(id).text());
  console.log(msg, JSON.stringify({path:path.replace(/\/space\/[^?]+/,'/space/room'),counts, row: search && [search.standing,search.time_control,search.stakes],game:game&&[game.outcome,game.time_control,game.stakes],ids:ids.filter(x=>/multiplayer-(waiting|game|error|new-opponent|find|cancel-search)$|^return-to-game-go$|^toast$/.test(x)),note}));
};
const backBrowser=scenarioAction({name:'backHistory',act: async w=>w.actors.get('alice').goBack()});
const desktop=scenarioAction({name:'desktop',act:async w=>{await actorUi(w,'alice'); await w.actors.get('alice').setViewport({width:1440,height:900})}});
const settle=async (s,n=1800)=>{await s.advanceTime(n);};
const waitIsVisible=async (s)=>{await (await uiOf(s)).get('multiplayer-waiting').expect.visible({timeoutMs:10000})};
async function firstPair(s,control='connect-four/5+0'){
  await s.apply(signInWithGoogle,'bob');
  await s.apply(startSpace,'bob');
  await s.read(readSpaceLink,'bob');
  await s.apply(givenOpponentSearch,'bob',control);
  await s.apply(pairGameOpponents,'alice',true);
  await s.until(w=>multiplayerView(w,'alice'), {maxMs:8000,pred:x=>x.game?.outcome==='ongoing'});
  await (await uiOf(s)).get('multiplayer-game').expect.visible({timeoutMs:5000});
}
async function finishLast(s) {
  await firstPair(s);
  await s.advanceTime(36000);
  await s.until(w=>multiplayerView(w,'alice'),{maxMs:10000,pred:x=>x.game?.outcome==='aborted'});
}

document.addEventListener('product-crash',ev=>console.log('CRASH',String(ev.detail?.stack??ev.detail).split('\n').slice(0,13).join(' -> ')));

for(const action of ['quick-after-result','quick-after-dismiss','quick-after-clear','new-opponent','new-opponent-interrupted','new-opponent-canceled','quick-after-restart','quick-after-result-different-game','return-to-settings']){
 test('finished / '+action,async()=>{
   await using s=await fresh();
   await preferRated(s);
   await online(s);
   await s.apply(tap,'browse-game-connect-four');
   const first=await waiting(s,'connect-four/5+0');
   await finishLast(s);
   const ui = await uiOf(s);
   await dump(s,action+' / first game over');
   console.log('RESULT IDS',Array.from((await ui.snapshotHtml()).matchAll(/data-testid="([^"]+)"/g),x=>x[1]).filter(x=>/opponent|result|close|dismiss|back|abort|again|rematch|multiplayer-find/.test(x)).slice(-23));
   if(action==='quick-after-dismiss'){if(await ui.get('game-result-close').isVisible())await s.apply(tap,'game-result-close');await s.apply(tap,Handles.navBack);}
   if(action==='quick-after-clear')await s.apply(tap,'game-result-close');
   if(action==='quick-after-restart')await s.apply(restartApp,'alice');
   if(action.startsWith('new-opponent')){
     if(action==='new-opponent') await s.apply(tap,'multiplayer-new-opponent');
     else {
       const net = await s.read(w=>w.harness.net);
       const held = net.holdHttp('alice',mutations);
       try {
         await s.apply(tap,'multiplayer-new-opponent');
         await s.until(()=>held.requestsStarted()>0,{maxMs:VISIT_MS});
         await waitIsVisible(s);
         if(action==='new-opponent-canceled')await s.apply(tap,'multiplayer-cancel-search');
         await s.apply(partition,'alice');
       } finally {net.releaseHttp('alice',mutations);}
       await settle(s,2500);
       await s.apply(restoreActorConnection,'alice');
       await settle(s,4000);
       await dump(s,action+' / reconnect');
       expect(await s.read(waitingSearchCount)).toBe(0);
       return;
     }
   } else {
     await online(s);
     await s.apply(tap,action==='return-to-settings'?'match-settings-connect-four':action==='quick-after-result-different-game'?'browse-game-chess':'browse-game-connect-four');
   }
   await settle(s,2000);
   await dump(s,action+' / reopen');
   if(action==='return-to-settings') {
    await (await uiOf(s)).get('multiplayer-find').expect.visible();
    expect(await s.read(waitingSearchCount)).toBe(0);
   } else {
     const next=await waiting(s,action==='quick-after-result-different-game'?'5+0':'connect-four/5+0');
     expect(next).not.toBe(first);
     await cancel(s,next);
   }
 },120000)
}
