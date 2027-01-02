import { chromium } from '@playwright/test';
import { appendFileSync } from 'node:fs';
const LIMIT=Number(process.argv[2]??900)*1000;
const O='https://www.gamezilla.app'; const w=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const b=await chromium.launch({args:['--no-sandbox']}); const t0=Date.now(); const at=()=>((Date.now()-t0)/1000).toFixed(1); const log=(...a:any[])=>console.log(at(),...a);
console.log('T0',new Date(t0).toISOString());
const get=async(p:string)=>(await fetch(O+p,{cache:'no-store',headers:{connection:'close'}})).text();
const swv=(t:string)=>/"version":"([^"]{6})/.exec(t)?.[1]??t.length+':'+Bun.hash(t).toString(36).slice(0,5);
const c=await b.newContext({viewport:{width:390,height:700}});
await c.exposeBinding('__log',(_s,m:string)=>log('  page',m));
await c.addInitScript(()=>{const g=globalThis as any;const h=()=>{try{return sessionStorage.getItem('__h')==='1'}catch{return false}};Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>h()?'hidden':'visible'});Object.defineProperty(document,'hidden',{configurable:true,get:h});g.__hide=()=>{sessionStorage.setItem('__h','1');document.dispatchEvent(new Event('visibilitychange'));};
 const f=g.fetch.bind(g); g.fetch=async(...a:any[])=>{const u=String(a[0]?.url??a[0]); const r=await f(...a); if(u.endsWith('/release.json')){const j=await r.clone().json().catch(()=>({}));g.__log('release.json '+j.sequence+' '+String(j.client).slice(0,6));} else if(u===location.origin+'/'){const t=await r.clone().text();g.__log('read page '+/client-build" content="([^"]{6})[^.]*\.(\d+)/.exec(t)?.slice(1).join(' '));} return r;};
 const sw=navigator.serviceWorker; if(sw){const U=ServiceWorkerRegistration.prototype.update; ServiceWorkerRegistration.prototype.update=async function(this:any){g.__log('update() called');const r=await U.call(this);g.__log('update() done installing='+!!this.installing+' waiting='+!!this.waiting);return r as any;}; const P=ServiceWorker.prototype.postMessage as any; ServiceWorker.prototype.postMessage=function(this:any,...a:any[]){g.__log('postMessage '+JSON.stringify(a[0])+' to '+this.state);return P.apply(this,a);} as any; sw.addEventListener('controllerchange',()=>g.__log('controllerchange'));}
 addEventListener('pagehide',()=>g.__log('pagehide')); g.__log('document '+(performance.getEntriesByType('navigation')[0] as any)?.type); });
const p=await c.newPage(); const cdp=await c.newCDPSession(p); await cdp.send('ServiceWorker.enable'); let lastV='';
cdp.on('ServiceWorker.workerVersionUpdated' as any,(e:any)=>{for(const v of e.versions){const s=`sw v${v.versionId} ${v.status} ${v.runningStatus}`;if(s!==lastV){log(s);lastV=s;}}});
p.on('load',()=>log('LOAD')); p.on('request',q=>{if(q.isNavigationRequest())log('NAV request',q.url().slice(25));}); p.on('response',q=>{if(q.request().isNavigationRequest())log('NAV response',q.status(),'sw',q.fromServiceWorker());});
p.on('pageerror',e=>log('ERR',String(e).slice(0,140))); await p.goto(O+'/more');
for(let i=0;i<240;i++){ if(await p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())?.active).catch(()=>false)) break; await w(500);} log('READY'); await w(1500); await p.evaluate(()=>(globalThis as any).__hide());
let last='',news=0,end=Infinity;
while(Date.now()-t0<LIMIT&&Date.now()<end){ const [r,s]=await Promise.all([get('/release.json'),get('/offline-play.js')]).catch(()=>['','']); if(r&&s){const j=JSON.parse(r);const k=`${j.sequence} ${j.client.slice(0,6)} sw ${swv(s)}`; if(k!==last){log('NODE sees',k);if(last&&j.client.slice(0,6)!==last.split(' ')[1]&&++news===Number(process.argv[3]??4))end=Date.now()+45000;last=k;}} await w(700);}
log('end'); await b.close(); process.exit(0);
