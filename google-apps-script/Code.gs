const PORTAL_ORIGIN = 'https://jonghoonc5216.github.io';
function properties_(){return PropertiesService.getScriptProperties();}
function safeName_(value){if(typeof value!=='string'||!value.trim()||value.trim().length>60)throw new Error('이름(아이디)을 입력해 주세요.');return value.trim();}
function same_(a,b){a=String(a||'');b=String(b||'');if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function sign_(value){return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(value,properties_().getProperty('SESSION_SECRET'),Utilities.Charset.UTF_8)).replace(/=+$/,'');}
function makeToken_(name,remember){const text=Utilities.base64EncodeWebSafe(JSON.stringify({name:name,expires:Date.now()+(remember===true?30*24:12)*3600000}),Utilities.Charset.UTF_8).replace(/=+$/,'');return text+'.'+sign_(text);}
function tokenName_(token){try{const parts=String(token||'').split('.');if(parts.length!==2||!same_(parts[1],sign_(parts[0])))return null;const item=JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'));return item.expires>Date.now()?safeName_(item.name):null;}catch(error){return null;}}
function sheet_(){const id=properties_().getProperty('LOG_SHEET_ID');if(!id)throw new Error('관리자의 기록 저장소 설정이 필요합니다.');return SpreadsheetApp.openById(id);}
function login_(body){
  const name=safeName_(body.name),expected=properties_().getProperty('ACCESS_CODE');if(!/^\d{4}$/.test(expected||''))throw new Error('관리자의 로그인 설정이 필요합니다.');
  if(!/^\d{4}$/.test(String(body.code||''))||!same_(body.code,expected))throw new Error('전화번호가 맞지 않습니다.');
  return {ok:true,token:makeToken_(name,body.remember)};
}
function saveEvents_(body){
  if(!tokenName_(body.token))throw new Error('다시 로그인해 주세요.');
  if(!Array.isArray(body.records)||!body.records.length||body.records.length>50)throw new Error('기록 형식을 확인해 주세요.');
  const accepted=[];
  for(const record of body.records){const sealed=record.sealed;if(!/^[a-f\d-]{36}$/i.test(record.id||'')||!Number.isFinite(Date.parse(record.at))||Math.abs(Date.now()-Date.parse(record.at))>86400000||sealed?.v!==1||typeof sealed.iv!=='string'||typeof sealed.data!=='string'||sealed.data.length>12000)throw new Error('기록 형식을 확인해 주세요.');accepted.push(record);}
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{const book=sheet_();for(const record of accepted){const month=Utilities.formatDate(new Date(record.at),'Asia/Seoul','yyyy-MM');let page=book.getSheetByName(month);if(!page){page=book.insertSheet(month);page.appendRow(['event_id','time_utc','encrypted_record']);page.setFrozenRows(1);}const duplicate=page.getRange('A:A').createTextFinder(record.id).matchEntireCell(true).findNext();if(!duplicate)page.appendRow([record.id,record.at,JSON.stringify(record.sealed)]);}}finally{lock.releaseLock();}
  return {ok:true,accepted:accepted.length};
}
function response_(nonce,value){
  const packet=JSON.stringify(Object.assign({type:'saman:portal-response',nonce:nonce},value)).replace(/</g,'\\u003c');
  return HtmlService.createHtmlOutput('<!doctype html><meta charset="utf-8"><script>window.top.postMessage('+packet+','+JSON.stringify(PORTAL_ORIGIN)+');<\/script>').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function doPost(event){
  const fields=event?.parameter||{},nonce=String(fields.nonce||'');if(!/^[a-f\d-]{36}$/i.test(nonce))return HtmlService.createHtmlOutput('Invalid request');
  try{const input=String(fields.payload||'');if(input.length>100000)throw new Error('요청 크기를 확인해 주세요.');const body=JSON.parse(input),action=String(fields.action||'');if(action==='login')return response_(nonce,login_(body));if(action==='events')return response_(nonce,saveEvents_(body));throw new Error('지원하지 않는 요청입니다.');}catch(error){return response_(nonce,{ok:false,error:error.message||'요청을 처리하지 못했습니다.'});}
}
function doGet(){return ContentService.createTextOutput(JSON.stringify({service:'SamAn department usage',configured:!!properties_().getProperty('LOG_SHEET_ID')})).setMimeType(ContentService.MimeType.JSON);}
function setupPortal(){
  const props=properties_(),code=props.getProperty('ACCESS_CODE'),to=props.getProperty('REPORT_TO');
  if(!/^\d{4}$/.test(code||''))throw new Error('Script properties에 ACCESS_CODE를 설정하세요.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to||''))throw new Error('Script properties에 REPORT_TO를 설정하세요.');
  if(!props.getProperty('SESSION_SECRET'))props.setProperty('SESSION_SECRET',Utilities.getUuid()+Utilities.getUuid());
  if(!props.getProperty('LOG_SHEET_ID')){const book=SpreadsheetApp.create('삼안 국토본부 입찰 업무도구 사용기록');book.setSpreadsheetTimeZone('Asia/Seoul');props.setProperty('LOG_SHEET_ID',book.getId());}
  if(!ScriptApp.getProjectTriggers().some(trigger=>trigger.getHandlerFunction()==='sendMonthlyUsageReport'))ScriptApp.newTrigger('sendMonthlyUsageReport').timeBased().onMonthDay(1).atHour(9).nearMinute(15).inTimezone('Asia/Seoul').create();
  console.log('Setup complete. Private encrypted record storage and monthly trigger are ready.');
}
function reportMonth_(){const current=Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM').split('-').map(Number);return Utilities.formatDate(new Date(Date.UTC(current[0],current[1]-2,1)),'UTC','yyyy-MM');}
function makeReport_(month){
  const page=sheet_().getSheetByName(month),records=page&&page.getLastRow()>1?page.getRange(2,3,page.getLastRow()-1,1).getValues().map(row=>JSON.parse(String(row[0]))):[];
  const template=HtmlService.createTemplateFromFile('Report');template.envelope=JSON.stringify({month:month,salt:PORTAL_PUBLIC_CONFIG.salt,iterations:PORTAL_PUBLIC_CONFIG.iterations,records:records}).replace(/</g,'\\u003c');
  return Utilities.newBlob(template.evaluate().getContent(),'text/html','삼안_입찰업무_사용현황_'+month+'.html');
}
function sendMonthlyUsageReport(){
  const props=properties_(),month=reportMonth_(),marker='REPORT_'+month,lock=LockService.getScriptLock();lock.waitLock(20000);
  try{const status=props.getProperty(marker);if(status==='sent')return;if(status==='sending'||status==='needs_review')throw new Error('이 월의 발송 상태를 확인한 후 다시 실행해 주세요.');const to=props.getProperty('REPORT_TO');if(!to)throw new Error('보고서 수신 주소가 없습니다.');if(MailApp.getRemainingDailyQuota()<1)throw new Error('오늘 메일 발송 한도가 부족합니다.');const attachment=makeReport_(month);props.setProperty(marker,'sending');try{MailApp.sendEmail({to:to,subject:'[삼안] '+month+' 국토본부 입찰 업무도구 사용현황',body:'월간 사용기록입니다. 첨부 HTML 파일을 내려받아 Chrome 또는 Edge로 열고 부서 공통번호를 입력하세요. 이름과 전체 기록은 첨부파일 안에 암호화되어 있습니다.',attachments:[attachment]});props.setProperty(marker,'sent');}catch(error){props.setProperty(marker,'needs_review');throw new Error('메일 발송 결과를 확인해 주세요. 자동으로 중복 발송하지 않습니다.');}}finally{lock.releaseLock();}
}
function sendTestReport(){const month=Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM'),to=properties_().getProperty('REPORT_TO');if(!to)throw new Error('보고서 수신 주소가 없습니다.');MailApp.sendEmail({to:to,subject:'[삼안] 사용기록 연결 시험 보고서',body:'관리자가 요청한 연결 시험입니다. 첨부파일은 부서 공통번호로 열 수 있습니다.',attachments:[makeReport_(month)]});}
