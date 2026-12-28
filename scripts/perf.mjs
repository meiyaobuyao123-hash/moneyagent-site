import {createServer} from 'node:http'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {launch} from 'chrome-launcher'
import lighthouse from 'lighthouse'
const server=createServer((req,res)=>{
 const path=req.url==='/'?'index.html':req.url.slice(1)
 if(!['index.html','index.css','site.js','robots.txt','favicon.ico'].includes(path)){res.writeHead(404);return res.end()}
 const type=path.endsWith('css')?'text/css':path.endsWith('.js')?'text/javascript':'text/html'
 res.writeHead(200,{'Content-Type':type+';charset=utf-8','Cache-Control':'public,max-age=86400','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline';script-src 'self';base-uri 'none';object-src 'none';frame-ancestors 'none'"})
 res.end(path.includes('ico')||path.includes('txt')?'':readFileSync('dist/'+path))
})
await new Promise(f=>server.listen(0,'127.0.0.1',f))
let chrome
try{
 chrome=await launch({chromePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',chromeFlags:['--headless=new','--no-first-run','--disable-background-networking','--disable-sync','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],userDataDir:mkdtempSync(resolve('.build','lh-'))})
 const {lhr}=await lighthouse('http://127.0.0.1:'+server.address().port+'/',{port:chrome.port,onlyCategories:['performance','accessibility','best-practices'],logLevel:'error',throttlingMethod:'simulate'})
 const r={scores:Object.fromEntries(Object.entries(lhr.categories).map(([k,v])=>[k,Math.round(v.score*100)])),lcp:lhr.audits['largest-contentful-paint'].numericValue,issues:Object.values(lhr.audits).filter(x=>x.score===0).map(x=>x.id),modem:lhr.configSettings.throttling}
 writeFileSync('docs/reports/performance.json',JSON.stringify(r,null,2)+'\n');console.log(r)
 if(Object.values(r.scores).some(s=>s<90)||r.lcp>2500)process.exitCode=1
}finally{if(chrome)await chrome.kill();server.close()}
