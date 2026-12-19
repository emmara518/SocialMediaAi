import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox']});
const p = await b.newPage();
await p.setViewport({width:390,height:844,deviceScaleFactor:2});
await p.goto('http://127.0.0.1:4173',{waitUntil:'networkidle2'});
const login = await p.evaluate(async()=>{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'emmara518@gmail.com',password:'strategist-local-2026'})});return r.status;});
console.log('login',login);
await p.goto('http://127.0.0.1:4173',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,1500));
const aria = await p.evaluate(()=>Array.from(document.querySelectorAll('button')).map(b=>b.getAttribute('aria-label')).filter(Boolean));
console.log('aria-labels', JSON.stringify(aria).slice(0,400));
const dialogs = await p.evaluate(()=>document.querySelectorAll('[role="dialog"]').length);
console.log('dialogs before', dialogs);
try { await p.click('button[aria-label="القائمة"]'); console.log('clicked via puppeteer'); } catch(e){ console.log('click failed', e.message.slice(0,120)); }
await new Promise(r=>setTimeout(r,1200));
console.log('dialogs after', await p.evaluate(()=>document.querySelectorAll('[role="dialog"]').length));
const labels = await p.evaluate(()=>Array.from(document.querySelectorAll('[role="dialog"] button')).map(b=>(b.textContent||'').trim().slice(0,40)));
console.log('drawer buttons', JSON.stringify(labels).slice(0,900));
await b.close();
