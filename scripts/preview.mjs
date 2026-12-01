import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const allowed=new Set(['index.html','prespec.html','bids.html','contracts.html','styles.css','workspace.css','app.mjs','core.mjs','xlsx.mjs','tools.mjs','shell.mjs','bids.mjs','bid-search.mjs','contracts-core.mjs','contracts.mjs','assets/saman.ico','assets/defaults.json']);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon'};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost'),name=decodeURIComponent(url.pathname).replace(/^\//,'')||'index.html';
    const path=resolve(root,name),rel=relative(root,path).replaceAll('\\','/');
    if(isAbsolute(rel)||!allowed.has(rel))throw new Error();
    const data=await readFile(path);res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(data);
  }catch{res.writeHead(404);res.end('Not found');}
});
server.listen(Number(process.env.PORT||4173),'127.0.0.1',()=>console.log('Local: http://127.0.0.1:'+(process.env.PORT||4173)));
