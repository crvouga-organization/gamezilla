import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { splitWorkerModules } from './split-worker';
const r:any = await (splitWorkerModules as any)({entry: '/home/chris-vouga/.t3/worktrees/gamezilla/t3-c554ede9-c9360339b83fe0b5/apps/product-ts/src/worker.ts', outdir: process.argv[2], absWorkingDir: '/home/chris-vouga/.t3/worktrees/gamezilla/t3-c554ede9-c9360339b83fe0b5'}).catch((e:any)=>{console.error(String(e));process.exit(1)});
const mf = r.metafile ?? r;
const outs = new Map<string, any>(Object.entries(mf.outputs).map(([k,v])=>[basename(k),v]));
const st=(o:any,k:string)=>o.imports.filter((e:any)=>!e.external&&e.kind===k).map((e:any)=>basename(e.path));
const api = st(outs.get('worker.js'),'dynamic-import').find((n:string)=>n.includes('product-server'));
const seen=new Set<string>();const q=[api];while(q.length){const n=q.pop();if(seen.has(n))continue;seen.add(n);q.push(...st(outs.get(n),'import-statement'));}
const m=new Map<string,number>();let t=0;for(const n of seen){t+=statSync(process.argv[2]+'/'+n).size;for(const [i,x] of Object.entries<any>(outs.get(n).inputs))m.set(i,(m.get(i)??0)+x.bytesInOutput);}
console.log(t);for(const [k,v] of [...m].sort((a,b)=>b[1]-a[1]))console.log(v+'\t'+k);
