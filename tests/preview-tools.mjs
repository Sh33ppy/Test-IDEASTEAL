// Development-only synthetic data. This server and fixtures are excluded from build.mjs.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const config=JSON.parse(await readFile(resolve(root,'assets/defaults.json'),'utf8'));
Object.assign(config,{search_keywords:['공원'],exclude_keywords:[],min_budget_amount:10000000,auto_enabled:false});config.notification.business_hours_only=false;config.notification.weekdays_only=false;
const files=['index.html','prespec.html','bids.html','contracts.html','styles.css','workspace.css','app.mjs','core.mjs','xlsx.mjs','tools.mjs','shell.mjs','bids.mjs','bid-search.mjs','contracts-core.mjs','contracts.mjs','assets/saman.ico','assets/defaults.json'];
const allowed=new Set(files),types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon'};
function setup(tool){return `
const prefix='saman.prespec.web.v2.';
if(!sessionStorage.getItem('saman.workspace.qa-ready')){
 localStorage.setItem(prefix+'config',${JSON.stringify(JSON.stringify(config))});
 sessionStorage.setItem(prefix+'api-key','synthetic-workspace-qa-key');sessionStorage.setItem('saman.workspace.qa-ready','1');
 for(const store of [prefix+'state','saman.bid.web.v1.state'])localStorage.removeItem(store);localStorage.removeItem('saman.contract.web.v1.cache');
}
const actualFetch=window.fetch.bind(window);let calls=0;
window.fetch=async(resource,options)=>{
 const url=new URL(String(resource),location.href);
 if(url.origin==='https://apis.data.go.kr'){
  calls++;
  const bids=url.pathname.includes('BidPublicInfo');
  const a=bids?{bidNtceNo:'QA-BID-100',bidNtceOrd:'000',bidNtceNm:'공원 입찰 설계 (시험 자료)',bidNtceDt:'2026-12-01 06:15:00',bidClseDt:'2026-12-10 18:00:00',asignBdgtAmt:70000000}:{bfSpecRgstNo:'QA-SPEC-100',prdctClsfcNoNm:'공원 사전규격 (시험 자료)',rgstDt:'2026-12-01 06:15:00',opninRgstClseDt:'2026-12-08 18:00:00',asignBdgtAmt:70000000};
  const b=bids?{...a,bidNtceNo:'QA-BID-101',bidNtceNm:'공원 새 입찰 (시험 자료)'}:{...a,bfSpecRgstNo:'QA-SPEC-101',prdctClsfcNoNm:'공원 새 사전규격 (시험 자료)'};
  if(bids)b.bidNtceDt='2026-12-01 10:15:00';
  const baseline=bids?[a,{...a,bidNtceNo:'QA-BID-102',bidNtceNm:'공원 환경영향평가 용역 (시험 자료)',bidNtceDt:'2026-12-01 07:15:00'},{...a,bidNtceNo:'QA-BID-103',bidNtceNm:'공원 환경 영향 검토 (시험 자료)',bidNtceDt:'2026-12-01 08:15:00'},{...a,bidNtceNo:'QA-BID-104',bidNtceNm:'공원 조성 설계 (시험 자료)',bidNtceDt:'2026-12-01 09:15:00'}]:[a];
  const items=calls===1?baseline:[...baseline,b];document.documentElement.dataset.qaApiCalls=String(calls);
  return new Response(JSON.stringify({response:{header:{resultCode:'00'},body:{items,totalCount:items.length}}}),{status:200});
 }
 if(url.origin==='https://www.g2b.go.kr'){
  const date=new Date(Date.now()+9*3600000).toISOString().slice(0,10).replaceAll('-','');
  const row=(no,company,amount)=>({bizNo:no,bizOrd:'00',bizNm:'공원 계약 '+no+' (시험 자료)',pbancInstUntyGrpNm:'충청북도 청주시',dmstUntyGrpNm:'충청북도 청주시',prcmBsneAreaNm:'기술용역',ctrtSrchItm01:date,ctrtSrchItm14:company,ctrtAmt:amount,bidCtrtMthdNm:'일반경쟁'});
  const rows=[row('QA-C1','(주)삼안',70000000),row('QA-C2','주식회사 삼안',40000000),row('QA-C3','테스트업체',80000000)];
  return new Response(JSON.stringify({ErrorCode:0,dlSetParamM:{totalSize:rows.length},dlTotalSrchL:rows}));
 }
 return actualFetch(resource,options);
};
await import('/${tool==='contracts'?'contracts':'app'}.mjs?v=3.1.0');
`;}
http.createServer(async(req,res)=>{
 try{
  const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';res.setHeader('Cache-Control','no-store');
  if(name.startsWith('__qa/')){const tool=name.slice(5).replace('.mjs','');if(!['prespec','bids','contracts'].includes(tool))throw new Error();res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(setup(tool));return;}
  if(!allowed.has(name)){res.writeHead(404);res.end('Not found');return;}
  let contents=await readFile(resolve(root,name));
  if(['prespec.html','bids.html','contracts.html'].includes(name)){const tool=name.replace('.html',''),module=tool==='contracts'?'contracts':'app';contents=contents.toString('utf8').replace(`src="./${module}.mjs?v=3.1.0"`,`src="/__qa/${tool}.mjs"`);}
  res.setHeader('Content-Type',types[extname(name)]);res.end(contents);
 }catch{res.writeHead(500);res.end('QA preview failed');}
}).listen(4176,'127.0.0.1',()=>console.log('Local QA: http://127.0.0.1:4176 (synthetic program data)'));
