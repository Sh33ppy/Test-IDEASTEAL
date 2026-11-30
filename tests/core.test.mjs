import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { initialState, normalize, merge, prune, removeSelected, parseResponse, fetchRecords, validateConfig, inSchedule, kstDay } from '../core.mjs';
import { makeXlsx } from '../xlsx.mjs';
const defaults=JSON.parse(await readFile(new URL('../assets/defaults.json',import.meta.url),'utf8'));
const config=validateConfig(defaults,defaults);
const now=new Date('2026-11-30T03:00:00Z');
const record=(number,title='공원 조성 설계 용역')=>normalize({bfSpecRgstNo:number,prdctClsfcNoNm:title,asignBdgtAmt:'70000000',dminsttNm:'시험기관',bfSpecRgstDt:'202611301000',opninRgstClseDt:'202612071800'});
test('first successful query establishes a baseline, a new number creates an event',()=>{
  const first=merge(initialState(),[record('100')],1,now);assert.equal(first.baseline,true);assert.equal(first.added,0);assert.equal(first.state.events.length,0);
  const second=merge(first.state,[record('100'),record('101')],1,now);assert.equal(second.added,1);assert.equal(second.state.events[0].key,'spec:101');
  assert.equal(merge(second.state,[record('101','공원 조성 변경')],1,now).added,0);
});
test('retention at the seven-day boundary removes both read and unread contents and keeps identities',()=>{
  const s=initialState();s.initial_sync_pending=false;
  const a=merge(s,[record('a')],1,new Date(+now-7*86400000));
  const b=merge(a.state,[record('b')],1,new Date(+now-6*86400000));b.state.events.find(e=>e.key==='spec:a').read=true;
  const result=prune(b.state,1,now);assert.deepEqual(result.events.map(e=>e.key),['spec:b']);assert.equal(result.records['spec:a'],undefined);assert.ok(result.known_keys.includes('spec:a'));
  assert.equal(merge(result,[record('a'),record('b')],1,now).added,0);
});
test('selected deletion persists through serialization and re-query',()=>{
  const s=initialState();s.initial_sync_pending=false;const result=merge(s,[record('100'),record('101')],1,now);
  const deleted=JSON.parse(JSON.stringify(removeSelected(result.state,['spec:100'])));
  assert.equal(deleted.events.length,1);assert.equal(deleted.records['spec:100'],undefined);assert.equal(merge(deleted,[record('100'),record('101')],1,now).added,0);
});
test('JSON and XML authentication errors expose useful codes without reflected keys',()=>{
  for(const raw of ['<OpenAPI_ServiceResponse><returnReasonCode>30</returnReasonCode><returnAuthMsg>secret-key</returnAuthMsg></OpenAPI_ServiceResponse>',JSON.stringify({OpenAPI_ServiceResponse:{cmmMsgHeader:{returnReasonCode:'30',returnAuthMsg:'secret-key'}}})]){
    assert.throws(()=>parseResponse(raw,403),e=>e.code==='API_30'&&!e.message.includes('secret-key'));
  }
  assert.throws(()=>parseResponse(JSON.stringify({response:{header:{resultCode:'22'},body:{}}})),/일일/);
});
test('raw and encoded alternate keys are sent to the official endpoint without double encoding',async()=>{
  for(const key of ['other+person/key=',encodeURIComponent('other+person/key=')]){
    const calls=[];const rows=await fetchRecords(config,key,initialState(),{now,fetchImpl:async(url,options)=>{calls.push(new URL(url));assert.equal(options.credentials,'omit');return new Response(JSON.stringify({response:{header:{resultCode:'00'},body:{items:[{bfSpecRgstNo:'200',prdctClsfcNoNm:'공원 조성 설계',asignBdgtAmt:60000000}],totalCount:1}}}));}});
    assert.equal(calls[0].searchParams.get('serviceKey'),'other+person/key=');assert.equal(calls[0].origin,'https://apis.data.go.kr');assert.equal(rows.length,1);
  }
});
test('pagination, includes, excludes, minimum budget, and endpoint deduplication',async()=>{
  let calls=0;const result=await fetchRecords(config,'synthetic-test-key',initialState(),{now,fetchImpl:async()=>{calls++;return new Response(JSON.stringify({response:{header:{resultCode:'00'},body:{totalCount:1000,items:calls===1?[{bfSpecRgstNo:'1',prdctClsfcNoNm:'공원 설계',asignBdgtAmt:60000000},{bfSpecRgstNo:'2',prdctClsfcNoNm:'공원 감리',asignBdgtAmt:60000000},{bfSpecRgstNo:'3',prdctClsfcNoNm:'공원 용역',asignBdgtAmt:10000000}]:[{bfSpecRgstNo:'4',prdctClsfcNoNm:'조경 설계',asignBdgtAmt:80000000}]}}}));}});
  assert.equal(calls,2);assert.deepEqual(result.map(r=>r.number),['1','4']);
});
test('business schedule uses Korea time and manual queries need not use this gate',()=>{
  assert.equal(kstDay(new Date('2026-11-29T16:00:00Z')),'2026-11-30');
  assert.equal(inSchedule(config,now),true);assert.equal(inSchedule(config,new Date('2026-11-29T03:00:00Z')),false);
  assert.equal(inSchedule({...config,auto_enabled:false},now),false);
});
test('configuration validates weeks, timing and removes credentials before backup',()=>{
  assert.equal(config.api_key,undefined);assert.throws(()=>validateConfig({...config,retention_weeks:0},defaults));
  assert.throws(()=>validateConfig({...config,notification:{...config.notification,start_hour:20,end_hour:8}},defaults));
});
test('Excel export uses literal strings for formulas, supports Korean and freezes the header',async()=>{
  const bytes=makeXlsx([['사업명','금액'],['=HYPERLINK("https://invalid.example")',70000000],['삼안 & 공원',null]]);
  assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);
  const raw=new TextDecoder().decode(bytes);assert.ok(raw.includes('inlineStr'));assert.ok(raw.includes('ySplit="1"'));assert.ok(!raw.includes('<f>'));
  await mkdir(new URL('./output/',import.meta.url),{recursive:true});await writeFile(new URL('./output/verification.xlsx',import.meta.url),bytes);
});
