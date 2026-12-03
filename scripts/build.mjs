import { mkdir, copyFile, readdir, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(root, 'dist');
await mkdir(join(out,'assets'), { recursive:true });
const allowed = ['index.html', 'prespec.html', 'bids.html', 'contracts.html', 'styles.css', 'workspace.css', 'login.css', 'app.mjs', 'core.mjs', 'xlsx.mjs', 'tools.mjs', 'shell.mjs', 'bids.mjs', 'bid-search.mjs', 'contracts-core.mjs', 'contracts.mjs', 'portal.mjs', 'portal-core.mjs', 'assets/saman-logo-transparent.png', 'assets/saman-logo-white.svg', 'assets/saman-symbol.svg', 'assets/portal-config.json', 'assets/defaults.json', '.nojekyll'];
for(const name of allowed) await copyFile(join(root,name),join(out,name));
async function verify(dir,prefix=''){
  for(const item of await readdir(dir,{withFileTypes:true})){
    const name=prefix+item.name;
    if(item.isDirectory())await verify(join(dir,item.name),name+'/');
    else if(!allowed.includes(name))await rm(join(dir,item.name));
  }
}
await verify(out);
console.log(`Static site ready: dist/ (${allowed.length} public files)`);
