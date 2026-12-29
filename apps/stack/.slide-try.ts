import { createRequire } from 'node:module';
const { chromium } = createRequire('/home/chris-vouga/.t3/worktrees/gamezilla/t3-compare-4070/product/developer-tools/storybook-harness/package.json')('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env['BUN_CHROME_PATH'], args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
const html = `<!doctype html><style>*{margin:0;box-sizing:border-box}html,body{height:100%}
.shell{display:flex;flex-direction:column;height:100%;overflow:hidden}
.clip{height:100%;overflow:hidden}
.bar{display:flex;flex-wrap:wrap}.banner{flex:0 0 100%;height:44px;background:#ddf}.row{height:57px;flex:1;background:#eee}
.stage{flex:1;background:#fee}</style>
<div class="clip"><div class="shell"><div class="bar"><div class="row">title</div></div><div class="stage"><p>board text</p><button>go</button></div></div></div>
<script>window.shifts=[];new PerformanceObserver(l=>{for(const e of l.getEntries())shifts.push([e.value.toFixed(5),e.hadRecentInput,e.sources.length])}).observe({type:'layout-shift',buffered:true});
const shell=document.querySelector('.shell'),bar=document.querySelector('.bar'),row=document.querySelector('.row');
const add=()=>{const b=document.createElement('div');b.className='banner';b.textContent='Spectating';bar.prepend(b)};
const settle=()=>new Promise(r=>setTimeout(r,500));
</script>`;
await page.setContent(html);
await page.waitForTimeout(700);
const run = async (label: string, body: string) => {
  const out = await page.evaluate(`(async()=>{document.querySelector('.banner')?.remove();await settle();await settle();shifts.length=0;${body};await settle();await settle();return JSON.stringify(shifts)})()`);
  console.log(label, out);
};
await run('plain insert', 'add()');
await run('waapi on shell', `add();shell.animate([{transform:'translateY(-44px)'},{transform:'none'}],{duration:200,easing:'ease-out'})`);
await run('waapi on each part', `add();for(const e of [row,document.querySelector('.stage')])e.animate([{transform:'translateY(-44px)'},{transform:'none'}],{duration:200})`);
await run('waapi, shell always has a transform node', `shell.style.willChange='transform';await settle();add();shell.animate([{transform:'translateY(-44px)'},{transform:'none'}],{duration:200})`);
await run('margin on the banner animated by css', `add();document.querySelector('.banner').animate([{marginTop:'-44px'},{marginTop:'0'}],{duration:200})`);
await run('resize observer', `shell.style.willChange='';let first=true;const ro=new ResizeObserver(()=>{if(first){first=false;return}shell.animate([{transform:'translateY(-44px)'},{transform:'none'}],{duration:200})});ro.observe(bar);await settle();add()`);
await run('removal', `add();await settle();await settle();shifts.length=0;document.querySelector('.banner').remove();shell.animate([{transform:'translateY(44px)'},{transform:'none'}],{duration:200})`);
await browser.close();
