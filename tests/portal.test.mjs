import test from 'node:test';
import assert from 'node:assert/strict';
import {passwordKey,keyVerifier,verifyAccessCode,encryptRecord,decryptRecord,makeSession,readSession,displayName,toBase64,PORTAL_LOGS,PORTAL_SESSION,PORTAL_REMEMBER} from '../portal-core.mjs';
const salt=toBase64(crypto.getRandomValues(new Uint8Array(16))),key=await passwordKey('1357',salt),config={salt,iterations:100000,verifier:await keyVerifier(key)};
test('portal accepts arbitrary nonempty names but only the configured four digits',async()=>{
  assert.equal(displayName(' 개똥 '),'개똥');assert.equal(displayName('홍길동(설계)'),'홍길동(설계)');assert.throws(()=>displayName(' '));
  assert.deepEqual(await verifyAccessCode('1357',config),key);
  for(const code of ['','0000','13570',' 1357','abcd'])assert.equal(await verifyAccessCode(code,config),null);
});
test('portal sessions expire and reject damaged proofs; names are not stored in clear text',async()=>{
  const now=Date.now(),session=await makeSession('개똥',key,'',now),serialized=JSON.stringify(session);
  assert.ok(!serialized.includes('개똥'));assert.equal((await readSession(serialized,now)).name,'개똥');assert.equal(await readSession(serialized,now+12*3600000),null);
  session.proof.data=(session.proof.data[0]==='A'?'B':'A')+session.proof.data.slice(1);assert.equal(await readSession(JSON.stringify(session),now),null);
});
test('remembered sessions last thirty days, while ordinary sessions retain their twelve-hour lifetime',async()=>{
  const now=Date.now(),remembered=JSON.stringify(await makeSession('기억할 사용자',key,'',now,true));
  assert.equal((await readSession(remembered,now+29*86400000)).name,'기억할 사용자');
  assert.equal(await readSession(remembered,now+30*86400000),null);
});
test('usage records use authenticated encryption and cannot be opened with a different key',async()=>{
  const event={name:'암호화된 사용자',action:'login'},sealed=await encryptRecord(event,key),other=await encryptRecord(event,key);
  assert.notEqual(sealed.iv,other.iv);assert.ok(!JSON.stringify(sealed).includes(event.name));assert.deepEqual(await decryptRecord(sealed,key),event);
  await assert.rejects(decryptRecord(sealed,crypto.getRandomValues(new Uint8Array(32))));
  const monthlyPayload={records:'사용기록'.repeat(50000)};assert.deepEqual(await decryptRecord(await encryptRecord(monthlyPayload,key),key),monthlyPayload);
});
test('local usage logging writes unique encrypted entries and includes only usage metadata',async()=>{
  const savedStorage=globalThis.localStorage,savedFetch=globalThis.fetch,items=new Map();
  globalThis.localStorage={setItem:(name,value)=>items.set(name,value),getItem:name=>items.get(name)||null};
  globalThis.fetch=async()=>new Response(JSON.stringify({...config,apiUrl:''}));
  try{
    const {recordUsage}=await import('../portal.mjs');
    const session={name:'로컬검증자',id:crypto.randomUUID(),key,token:''};
    await Promise.all([recordUsage(session,'portal','login'),recordUsage(session,'bids','open')]);
    assert.equal(items.size,2);for(const [name,raw]of items){assert.ok(name.startsWith(PORTAL_LOGS+'.'));assert.ok(!raw.includes(session.name));const record=await decryptRecord(JSON.parse(raw),key);assert.deepEqual(Object.keys(record).sort(),['action','at','id','name','session','tool']);}
  }finally{globalThis.localStorage=savedStorage;globalThis.fetch=savedFetch;}
});
test('auto login survives a new browser session only when selected; logout removes the saved login without clearing API settings',async()=>{
  const before={local:globalThis.localStorage,session:globalThis.sessionStorage,fetch:globalThis.fetch};
  const local=new Map(),tab=new Map(),storage=items=>({getItem:name=>items.get(name)||null,setItem:(name,value)=>items.set(name,value),removeItem:name=>items.delete(name)});
  globalThis.localStorage=storage(local);globalThis.sessionStorage=storage(tab);globalThis.fetch=async()=>new Response(JSON.stringify({...config,apiUrl:''}));
  const {loginPortal,currentPortalSession,logoutPortal}=await import('../portal.mjs');
  try{
    local.set('saman.prespec.web.v2.api-key','synthetic-keep');
    await loginPortal('자동로그인 사용자','1357',true);assert.ok(local.has(PORTAL_REMEMBER));
    assert.ok(!local.get(PORTAL_REMEMBER).includes('1357'));assert.ok(!local.get(PORTAL_REMEMBER).includes('자동로그인 사용자'));
    tab.clear();const restored=await currentPortalSession();assert.equal(restored.name,'자동로그인 사용자');assert.equal(restored.restored,true);assert.ok(tab.has(PORTAL_SESSION));
    await logoutPortal();assert.equal(local.has(PORTAL_REMEMBER),false);assert.equal(await currentPortalSession(),null);assert.equal(local.get('saman.prespec.web.v2.api-key'),'synthetic-keep');
    await loginPortal('일반 로그인','1357',false);assert.equal(local.has(PORTAL_REMEMBER),false);tab.clear();assert.equal(await currentPortalSession(),null);
    local.set(PORTAL_REMEMBER,'broken');assert.equal(await currentPortalSession(),null);assert.equal(local.has(PORTAL_REMEMBER),false);
  }finally{globalThis.localStorage=before.local;globalThis.sessionStorage=before.session;globalThis.fetch=before.fetch;}
});
