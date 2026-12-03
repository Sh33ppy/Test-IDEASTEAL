import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createHmac} from 'node:crypto';
const source=await readFile(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8');
function fixture(){
  const properties=new Map([['ACCESS_CODE','1357'],['REPORT_TO','manager@example.test'],['SESSION_SECRET','s'.repeat(40)],['LOG_SHEET_ID','private-sheet']]),pages=new Map(),mails=[];let triggerCount=0;
  const props={getProperty:name=>properties.get(name)||null,setProperty:(name,value)=>{properties.set(name,String(value));return props;}};
  const book={getSheetByName:name=>pages.get(name),insertSheet:name=>{const rows=[],page={rows,appendRow:row=>rows.push(row),setFrozenRows:()=>{},getRange:(...args)=>typeof args[0]==='string'?{createTextFinder:value=>({matchEntireCell:()=>({findNext:()=>rows.some(row=>row[0]===value)?{}:null})})}:{getValues:()=>rows.slice(args[0]-1,args[0]-1+args[2]).map(row=>[row[args[1]-1]])},getLastRow:()=>rows.length};pages.set(name,page);return page;}};
  const utilities={Charset:{UTF_8:'UTF-8'},getUuid:()=>crypto.randomUUID(),base64EncodeWebSafe:value=>Buffer.from(value).toString('base64url'),base64DecodeWebSafe:value=>Buffer.from(value,'base64url'),computeHmacSha256Signature:(value,key)=>createHmac('sha256',key).update(value).digest(),newBlob:value=>({getDataAsString:()=>Buffer.from(value).toString('utf8'),data:value}),formatDate:(date,zone,format)=>{const value=new Date(+date+(zone==='Asia/Seoul'?9*3600000:0)).toISOString();return format==='yyyy-MM'?value.slice(0,7):value;}};
  const context=vm.createContext({console,Utilities:utilities,PropertiesService:{getScriptProperties:()=>props},SpreadsheetApp:{openById:()=>book},LockService:{getScriptLock:()=>({waitLock:()=>{},releaseLock:()=>{}})},MailApp:{getRemainingDailyQuota:()=>10,sendEmail:packet=>mails.push(packet)},HtmlService:{createTemplateFromFile:()=>{const template={};template.evaluate=()=>({getContent:()=>template.envelope});return template;},createHtmlOutput:text=>({text,setXFrameOptionsMode(){return this;}}),XFrameOptionsMode:{ALLOWALL:'ALLOWALL'}},PORTAL_PUBLIC_CONFIG:{salt:'public-salt',iterations:100000},ScriptApp:{getProjectTriggers:()=>triggerCount?[{getHandlerFunction:()=>'sendMonthlyUsageReport'}]:[],newTrigger:()=>{const chain={timeBased:()=>chain,onMonthDay:()=>chain,atHour:()=>chain,nearMinute:()=>chain,inTimezone:()=>chain,create:()=>{triggerCount++;}};return chain;}}});
  context.console={log:()=>{}};vm.runInContext(source,context);return {context,properties,pages,mails,get triggerCount(){return triggerCount;}};
}
test('Google backend rejects wrong codes and missing signatures and stores only encrypted event bodies',()=>{
  const state=fixture(),api=state.context;
  assert.throws(()=>api.login_({name:'개똥',code:'0000'}));const {token}=api.login_({name:'개똥',code:'1357'});assert.ok(token);
  assert.throws(()=>api.saveEvents_({token:'',records:[]}));
  const event={id:crypto.randomUUID(),at:new Date().toISOString(),sealed:{v:1,iv:'iv',data:'encrypted'}};
  api.saveEvents_({token,records:[event]});api.saveEvents_({token,records:[event]});
  const rows=[...state.pages.values()][0].rows;assert.equal(rows.length,2);assert.ok(!JSON.stringify(rows).includes('개똥'));assert.equal(rows[1][2],JSON.stringify(event.sealed));
});
test('Google remembered-login tokens use the same thirty-day expiry as the web login',()=>{
  const api=fixture().context,now=Date.now();
  const decode=token=>JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString());
  const regular=decode(api.login_({name:'기본',code:'1357'}).token),remembered=decode(api.login_({name:'저장',code:'1357',remember:true}).token);
  assert.ok(Math.abs(regular.expires-now-12*3600000)<1000);assert.ok(Math.abs(remembered.expires-now-30*86400000)<1000);
});
test('Google setup creates one monthly trigger and monthly sends are idempotent',()=>{
  const state=fixture(),api=state.context;api.setupPortal();api.setupPortal();assert.equal(state.triggerCount,1);
  api.sendMonthlyUsageReport();api.sendMonthlyUsageReport();assert.equal(state.mails.length,1);assert.equal(state.mails[0].to,'manager@example.test');assert.ok(!state.mails[0].body.includes('1357'));assert.ok(Array.isArray(state.mails[0].attachments));
});
test('Google response correlation escapes HTML payloads and rejects uncorrelated requests',()=>{
  const api=fixture().context,nonce=crypto.randomUUID();assert.equal(api.doPost({parameter:{nonce:'invalid'}}).text,'Invalid request');
  const response=api.response_(nonce,{ok:false,error:'</script><script>unsafe</script>'});assert.ok(!response.text.includes('</script><script>unsafe'));
  assert.ok(response.text.includes(nonce));assert.ok(response.text.includes('https://jonghoonc5216.github.io'));assert.ok(response.text.endsWith('</script>'));
});
