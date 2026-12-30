// Modo escuro: segue o aparelho, escolha guardada, troca na partida, nos dois visuais. Uso: node tests/ui-tema.cjs [iphone|estreito|ipad|pc|deitado]
const SHOTS = require('path').join(__dirname, 'ui-shots');
const { chromium, devices } = require('playwright'); const { serve } = require('./serve.cjs');
(async()=>{const {base}=await serve(); const b=await chromium.launch(); let bad=0; const ok=(c,m)=>{console.log(c?'ok':'FALHOU',m); if(!c)bad++;};
const D={iphone:devices['iPhone 13'],estreito:{...devices['iPhone SE'],viewport:{width:320,height:568}},ipad:devices['iPad (gen 7)'],pc:{viewport:{width:1366,height:768}},deitado:devices['iPhone 13 landscape']};
for(const [t,d] of Object.entries(D).filter(([k])=>!process.argv[2]||k===process.argv[2])) for(const v of ['','?vidro=1']){
const c=await b.newContext({...d,deviceScaleFactor:2,colorScheme:'dark'}); const p=await c.newPage(); p.on('pageerror',e=>ok(false,e.message)); p.on('console',m=>{if(m.type()==='error'&&!/Failed to load/.test(m.text()))ok(false,m.text())});
const th=()=>p.evaluate(()=>document.documentElement.dataset.theme); const shot=n=>p.screenshot({path:`${SHOTS}/tema-${t}${v?'v':''}-${n}.png`});
const fits=()=>p.evaluate(()=>{const l=document.querySelector('#set-theme').parentElement,R=(l.closest('.sheet-body')||l).getBoundingClientRect();return [...l.querySelectorAll('*')].every(e=>{const q=e.getBoundingClientRect(),w=l.getBoundingClientRect();return !q.width||(q.right<=Math.min(w.right,R.right)+.5&&q.left>=w.left-.5)})&&l.scrollWidth<=l.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth});
await p.goto(base+'/index.html'+v); await p.waitForSelector('.screen-home'); const T=`${t}${v} `;
ok(await th()==='dark',T+'segue o aparelho escuro'); ok(await fits(),T+'opção cabe no início');
await p.locator('#set-theme').scrollIntoViewIfNeeded(); await shot('home');
await p.emulateMedia({colorScheme:'light'}); await p.waitForTimeout(150); ok(await th()==='light',T+'muda junto com o aparelho');
await p.click('#set-theme [data-value="dark"]'); ok(await th()==='dark',T+'escolhe escura'); await p.reload(); await p.waitForSelector('.screen-home'); ok(await th()==='dark',T+'escolha guardada');
ok(await p.getAttribute('#set-theme [data-value="dark"]','aria-checked')==='true',T+'botão marcado');
await p.fill('#home-name','Marina'); await p.click('#btn-bots'); await shot('config'); await p.click('[data-map="americas"]'); await p.click('#btn-local-start'); await p.waitForSelector('.panel-place',{timeout:90000}); await p.waitForTimeout(1500); await shot('jogo');
await p.evaluate(()=>{const s=document.querySelector('.map svg');const o=s.getAttribute('viewBox').split(' ').map(Number);s.setAttribute('viewBox',[o[0]+o[2]*.16,o[1]+o[3]*.14,o[2]*.62,o[3]*.62].join(' '))}); await p.waitForTimeout(200); await shot('perto');
await p.click('#btn-menu'); await p.waitForTimeout(400); ok(await fits(),T+'opção cabe no menu'); await shot('menu');
await p.click('#set-theme [data-value="light"]'); await p.waitForTimeout(150); ok(await th()==='light'&&await p.locator('.sheet-menu').count()===1,T+'troca durante a partida sem fechar o menu');
await p.click('#set-theme [data-value="auto"]'); ok(await p.evaluate(()=>localStorage.getItem('conquista.tema'))===null,T+'automático');
await c.close();}
console.log(bad?`${bad} falhas`:'tudo ok'); process.exit(bad?1:0)})();
