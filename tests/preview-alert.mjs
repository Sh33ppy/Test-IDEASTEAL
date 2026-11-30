// Isolated browser QA: synthetic data only, never included in the public build.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const defaults=JSON.parse(await readFile(resolve(root,'assets/defaults.json'),'utf8'));
const fixtureConfig={...defaults,search_keywords:['공원'],exclude_keywords:[],min_budget_amount:10000000,auto_enabled:false,notification:{...defaults.notification,interval_seconds:300}};
delete fixtureConfig.notification_defaults_revision;
const allowed=new Set(['styles.css','app.mjs','core.mjs','xlsx.mjs','assets/saman.ico','assets/defaults.json']);
const types={'.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon'};
const setup=`
const prefix='saman.prespec.web.v2.';
localStorage.setItem(prefix+'config',${JSON.stringify(JSON.stringify(fixtureConfig))});
localStorage.setItem(prefix+'state',JSON.stringify({version:2,records:{},events:[],known_keys:[],initial_sync_pending:true,last_success_at:null,last_query_count:0,failures:0,last_error:''}));
sessionStorage.setItem(prefix+'api-key','synthetic-browser-qa-key');
const originalFetch=window.fetch.bind(window);let calls=0;
window.fetch=async(resource,options)=>{
 const url=new URL(String(resource),location.href);
 if(url.origin!=='https://apis.data.go.kr')return originalFetch(resource,options);
 calls++;
 const a={bfSpecRgstNo:'QA-100',prdctClsfcNoNm:'공원 기본설계 (시험 자료)',rgstDt:'2026-12-01 06:15:25',rcptDt:'2026-12-01 06:20:00',asignBdgtAmt:70000000,dminsttNm:'테스트 기관'};
 const b={bfSpecRgstNo:'QA-101',prdctClsfcNoNm:'공원 신규 계획 (시험 자료)',rgstDt:'2026-12-01 06:30:00',asignBdgtAmt:80000000,dminsttNm:'테스트 기관'};
 const items=calls===1?[a]:[a,b];
 return new Response(JSON.stringify({response:{header:{resultCode:'00'},body:{items,totalCount:items.length}}}),{status:200});
};
await import('/app.mjs?v=2.1.0');
`;
http.createServer(async(req,res)=>{
 try{
  const name=new URL(req.url,'http://localhost').pathname.slice(1);
  res.setHeader('Cache-Control','no-store');
  if(!name){const html=await readFile(resolve(root,'index.html'),'utf8');res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html.replace('src="./app.mjs?v=2.1.0"','src="/__qa/setup.mjs"'));return;}
  if(name==='__qa/setup.mjs'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(setup);return;}
  if(!allowed.has(name)){res.writeHead(404);res.end('Not found');return;}
  res.setHeader('Content-Type',types[extname(name)]);res.end(await readFile(resolve(root,name)));
 }catch{res.writeHead(500);res.end('QA setup failed');}
}).listen(4175,'127.0.0.1',()=>console.log('Local QA: http://127.0.0.1:4175 (synthetic notices, no external API requests)'));
