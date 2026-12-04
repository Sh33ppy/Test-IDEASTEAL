import { VERSION, DEFAULT_BRAND, UserError, initialState, validState, normalize, prune, merge, removeSelected, migrateConfig, validateConfig, inSchedule, automaticQueryDue, fetchRecords, detailUrl, kstDay, formatAnnouncementDate, formatBudgetInput, parseBudgetInput,parseKeywords } from './core.mjs?v=4.1.2';
import { makeXlsx } from './xlsx.mjs?v=4.1.2';
import {fetchBidRecords,normalizeBid,bidDetailUrl,visibleBidRecords,bidRecentRange} from './bids.mjs?v=4.1.2';
import {initBidSearch} from './bid-search.mjs?v=4.1.2';
import {alertStoreKey} from './tools.mjs?v=4.1.2';
import {requirePortalSession,trackToolUsage} from './portal.mjs?v=4.1.2';

await requirePortalSession(document.documentElement.dataset.tool);
trackToolUsage(document.documentElement.dataset.tool);

const $ = id => document.getElementById(id);
const PREFIX = 'saman.prespec.web.v2.';
const IS_BID=document.documentElement.dataset.tool==='bids',TOOL=IS_BID?'bids':'prespec',TYPE=IS_BID?'입찰공고':'사전규격 공고';
const retentionWeeks=()=>IS_BID?1:config.retention_weeks;
const STORE = alertStoreKey(TOOL), CONFIG = PREFIX + 'config', KEY = PREFIX + 'api-key';
const recordLink=record=>IS_BID?bidDetailUrl(record):detailUrl(record.number);
const defaults = await fetch('./assets/defaults.json', { cache:'no-cache' }).then(r => { if (!r.ok) throw new Error('기본 설정을 불러오지 못했습니다.'); return r.json(); });
let config, state, apiKey = '', busy = false, filter = 'all', query = '', selected = new Set(), lastAttempt = 0, timer, audio;
const pendingNoticeIds=new Set();
const money = new Intl.NumberFormat('ko-KR');
const clock = new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', hour:'2-digit', minute:'2-digit', hour12:false });
const fullDate = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false });
const fmt = value => value && Number.isFinite(Date.parse(value)) ? fullDate.format(new Date(value)) : '—';
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
function toast(message) { clearTimeout(timer); $('toast').textContent = message; $('toast').hidden = false; timer = setTimeout(() => $('toast').hidden = true, 4200); }
function status(message, type = '') { $('query-status').textContent = message; $('query-status').parentElement.className = 'status-line' + (type ? ' '+type : ''); }
function loadJson(name, fallback) {
  const raw = localStorage.getItem(name);
  if (!raw) return structuredClone(fallback);
  try { return JSON.parse(raw); }
  catch { localStorage.setItem(name + '.recovery.' + Date.now(), raw); toast('손상된 저장 자료를 복구용으로 보존했습니다. 설정에서 목록을 가져올 수 있습니다.'); return structuredClone(fallback); }
}
function latestState() { const value = loadJson(STORE, initialState()); if (!validState(value)) throw new UserError('목록 저장 형식이 올바르지 않습니다. 설정에서 백업을 가져오세요.'); return value; }
function readConfig() {
  const saved=loadJson(CONFIG,defaults), migrated=migrateConfig(saved,defaults), next=validateConfig(migrated,defaults);
  if (JSON.stringify(saved)!==JSON.stringify(migrated)) localStorage.setItem(CONFIG,JSON.stringify(next));
  return next;
}
function commit(next) {
  try { localStorage.setItem(STORE, JSON.stringify(next)); }
  catch { throw new UserError('브라우저 저장 공간이 부족하거나 저장이 차단되었습니다. 먼저 목록을 백업하고 브라우저 설정을 확인하세요.'); }
  state = next;
}
function mutate(action) { commit(action(latestState())); render(); }
try {
  config = readConfig();
  state = latestState(); apiKey = sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '';
  commit(prune(state, retentionWeeks()));
} catch (error) {
  config = validateConfig(defaults,defaults); state = initialState();
  status(error instanceof UserError ? error.message : '브라우저 저장 기능을 사용할 수 없습니다. 일반 브라우저 창으로 다시 열어주세요.', 'error');
}
const storedRecords = () => state.events.map(e => ({ ...state.records[e.key], detectedAt:e.detected_at, read:!!e.read })).filter(r => r.id).reverse();
const activeRecords = () => {const records=storedRecords();return IS_BID?visibleBidRecords(records,readConfig(),{recentDays:7}):records;};
function shownRecords(records=activeRecords()) { return records.filter(r => (filter === 'all' || !r.read) && (!query || [r.title,r.organization,r.number,r.announcer].some(v => String(v||'').toLocaleLowerCase().includes(query)))); }
function render() {
  const all = activeRecords(), shown = shownRecords(all), active = new Set(all.map(r => r.id));
  selected = new Set([...selected].filter(id => active.has(id)));
  $('stat-total').replaceChildren(document.createTextNode(money.format(all.length)), el('small','','건'));
  const unread = all.filter(r => !r.read).length;
  $('stat-unread').replaceChildren(document.createTextNode(money.format(unread)), el('small','','건'));
  const ending = all.filter(r => r.deadline && Date.parse(r.deadline) >= Date.now() && Date.parse(r.deadline) <= Date.now()+7*86400000).length;
  $('stat-deadline').replaceChildren(document.createTextNode(money.format(ending)),el('small','','건'));
  $('stat-last').textContent = state.last_success_at ? clock.format(new Date(state.last_success_at)) : '조회 이력 없음';
  $('stat-last-date').textContent = state.last_success_at ? kstDay(new Date(state.last_success_at))+' · 한국시간' : apiKey ? '재확인을 눌러 시작하세요' : 'API 키를 설정해 주세요';
  $('list-count').textContent = shown.length === all.length ? money.format(all.length)+'건' : `${shown.length} / ${all.length}건`;
  const fragment = document.createDocumentFragment();
  for (const r of shown) {
    const row = el('tr', (r.read?'':'row-unread') + (selected.has(r.id)?' selected':'')); row.dataset.id = r.id; row.tabIndex=0;
    const selection = el('td'), box = el('input'); box.type='checkbox'; box.checked=selected.has(r.id); box.setAttribute('aria-label',r.title+' 선택');
    box.addEventListener('change',()=>{ box.checked?selected.add(r.id):selected.delete(r.id);render(); }); selection.append(box); row.append(selection);
    const read = el('td'); read.append(el('span','badge'+(r.read?'':' new'),r.read?'읽음':'신규')); row.append(read);
    const title = el('td'), link = r.number ? el('a','record-title',r.title) : el('span','record-title',r.title);
    if(r.number){ link.href=recordLink(r);link.target='_blank';link.rel='noopener noreferrer';link.addEventListener('click',()=>markRead([r.id])); }
    title.append(link,el('span','record-subtitle',`${r.category || '용역'} · 공고 일시 ${formatAnnouncementDate(r.date)}`)); row.append(title);
    row.append(el('td','',r.organization||'—'),el('td','numeric',r.budget===null?'미기재':money.format(r.budget)+' 원'));
    row.append(el('td','deadline'+(r.deadline&&Date.parse(r.deadline)>=Date.now()&&Date.parse(r.deadline)-Date.now()<3*86400000?' urgent':''),fmt(r.deadline)),el('td','number-cell',r.number||'—'));
    row.addEventListener('dblclick',event=>{if(!event.target.closest('a,input,button'))openDetail(r);});
    row.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target===row){event.preventDefault();openDetail(r);}if(event.key===' '&&event.target===row){event.preventDefault();selected.has(r.id)?selected.delete(r.id):selected.add(r.id);render();}});
    row.addEventListener('click',event=>{if(!event.target.closest('a,input,button')){selected.has(r.id)?selected.delete(r.id):selected.add(r.id);render();}});
    fragment.append(row);
  }
  $('record-rows').replaceChildren(fragment);
  $('empty-state').hidden = !!shown.length;
  if(!shown.length){
    const initial=state.initial_sync_pending,conditionHidden=IS_BID&&!all.length&&storedRecords().length>0,recoverable=!initial&&!conditionHidden&&state.last_query_count>0;
    $('empty-title').textContent = all.length ? '검색 결과가 없습니다' : conditionHidden ? '현재 검색 조건에 맞는 공고가 없습니다' : initial ? '첫 조회를 준비해 주세요' : recoverable ? '조회된 기존 공고를 불러올 수 있습니다' : '조건에 맞는 공고가 없습니다';
    $('empty-description').textContent = all.length ? '검색어 또는 읽음 필터를 변경해 주세요.' : conditionHidden ? '최근 7일 범위와 포함·제외 검색어, 예산 조건에 맞는 공고가 없습니다. 설정에서 조건을 변경하거나 수동조회로 이전 연도를 검색하세요.' : initial ? 'API 키를 설정하고 재확인을 누르면 기존 공고부터 목록에 표시합니다.' : recoverable ? `최근 조회 결과는 ${state.last_query_count}건입니다. 기존 공고 불러오기를 누르면 현재 조회 결과를 목록에 추가합니다.\n이전에 삭제한 공고도 포함될 수 있으며, 신규 알림은 울리지 않습니다.` : '현재 검색 조건의 조회 결과가 없거나 보관기간이 지났습니다. 설정을 확인하거나 재확인을 눌러주세요.';
    $('empty-action').hidden = !!all.length||conditionHidden; $('empty-action').disabled=busy;
    $('empty-action').textContent = !apiKey ? 'API 키 설정' : recoverable ? '기존 공고 불러오기' : '재확인';
  }
  $('selection-count').textContent = selected.size ? `${selected.size}건 선택됨` : '선택한 항목 없음';
  const checked=shown.filter(r=>selected.has(r.id)).length; $('select-all').checked=!!shown.length&&checked===shown.length; $('select-all').indeterminate=checked>0&&checked<shown.length;
  $('select-all').disabled=!shown.length;
  for(const id of ['check-button','settings-button','pause-button','bid-history-button'])if($(id))$(id).disabled=busy;
  $('read-selected').disabled=busy||!selected.size; $('delete-button').disabled=busy||!selected.size;
  $('read-all').disabled=busy||!unread; $('export-button').disabled=!all.length;
  if(!IS_BID){
    $('pause-button').textContent=config.auto_enabled?'자동조회 일시정지':'자동조회 재개';
    const scheduled=inSchedule(config);
    $('live-status').classList.toggle('paused',!apiKey||!scheduled);
    $('auto-status').textContent=!apiKey?'인증키 설정 필요':!config.auto_enabled?'자동조회 일시정지':scheduled?'자동조회 활성':'조회 시간 대기';
    const n=config.notification;
    $('schedule-text').textContent=`자동조회 : ${n.weekdays_only?'평일':'매일'} ${n.business_hours_only?String(n.start_hour).padStart(2,'0')+':00–'+String(n.end_hour).padStart(2,'0')+':00':'24시간'} · ${n.interval_seconds/60}분 간격 (한국시간)`;
  }
  if(IS_BID){const range=bidRecentRange();$('retention-text').textContent=`공고 일시 기준 최근 7일 전체 · ${range.start} ~ ${range.end} · 입찰마감 공고도 포함`;}else $('retention-text').textContent=`리스트 보관기간은 ${config.retention_weeks===1?'일주일':config.retention_weeks+'주('+config.retention_weeks*7+'일)'}로 설정됨. 필요에 따라 사용자에 따라 변경가능`;
}
function markRead(ids) { try { const chosen=new Set(ids);mutate(next=>{for(const e of next.events)if(chosen.has(e.key))e.read=true;return next;}); }catch(e){toast(e.message);} }
function openDetail(r) { if(!r.number){toast('공고 번호가 없습니다.');return;} const opened=window.open(recordLink(r),'_blank','noopener,noreferrer');void opened;markRead([r.id]);navigator.clipboard?.writeText(r.number).then(()=>toast('공고 번호를 복사했습니다. 홈페이지에서 상세 화면이 열리지 않으면 검색에 사용하세요.')).catch(()=>{}); }
function beep() { if(!config.notification.sound)return;try{audio ||= new (window.AudioContext||window.webkitAudioContext)();if(audio.state!=='running')return;const osc=audio.createOscillator(),gain=audio.createGain();osc.connect(gain);gain.connect(audio.destination);osc.frequency.value=740;gain.gain.setValueAtTime(.07,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.28);osc.start();osc.stop(audio.currentTime+.3);}catch{} }
function showNewNoticeAlarm(ids) {
  for (const id of ids) if (state.records[id]) pendingNoticeIds.add(id);
  const records=[...pendingNoticeIds].map(id=>state.records[id]).filter(Boolean);
  if (!records.length) return;
  if(window.parent!==window){window.parent.postMessage({type:'saman:new-notices',tool:TOOL,count:records.length,titles:records.slice(-3).reverse().map(r=>r.title)},location.origin);pendingNoticeIds.clear();return;}
  $('new-notice-message').textContent=`새로운 ${TYPE} ${money.format(records.length)}건이 조회되었습니다.`;
  $('new-notice-time').textContent=`조회 시각 ${fmt(state.last_success_at)} · 한국시간`;
  $('new-notice-list').replaceChildren(...records.slice(-3).reverse().map(r=>el('li','',r.title)));
  const more=records.length-3;$('new-notice-more').hidden=more<=0;$('new-notice-more').textContent=more>0?`외 ${money.format(more)}건은 목록에서 확인하세요.`:'';
  if (!$('new-notice-dialog').open) $('new-notice-dialog').showModal();
}
async function performCheck({ includeExisting = false } = {}) {
  if(busy)return;
  if(!apiKey){showSettings();status('API 인증키를 입력한 뒤 재확인을 눌러주세요.');return;}
  busy=true;lastAttempt=Date.now();render();status(`나라장터 ${IS_BID?'입찰공고':'사전규격'}을 조회하고 있습니다.`,'loading');
  try{
    const records=await (IS_BID?fetchBidRecords:fetchRecords)(config,apiKey,latestState(),{progress:({requests,page})=>status(`나라장터 조회 중 · 요청 ${requests}회 · ${page}페이지`,'loading')});
    const result=merge(latestState(),records,retentionWeeks(),new Date(),{includeExisting});
    commit(result.state);
    if(includeExisting){filter='all';query='';$('search-input').value='';document.querySelectorAll('[data-filter]').forEach(button=>{const active=button.dataset.filter==='all';button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});}
    status(IS_BID?`조회 완료 · 이번 신규 ${result.added}건 · 최근 7일 조건에 맞는 목록 ${activeRecords().length}건${result.baseline?' · 기존 공고는 읽음 처리':''}`:includeExisting?`기존 공고 불러오기 완료 · ${result.loaded}건을 목록에 추가 · 기존 공고는 읽음 처리` : result.baseline?`최초 조회 완료 · 기존 ${result.loaded}건을 목록에 표시 · 기존 공고는 읽음 처리, 이후 신규 공고부터 알림`:`조회 완료 · 이번 신규 ${result.added}건 · 보관 목록 ${activeRecords().length}건 · 조건에 맞는 조회 결과 ${records.length}건`);
    if(result.added){toast(`새 ${TYPE} ${result.added}건이 등록되었습니다.`);beep();showNewNoticeAlarm(result.newKeys);}
  }catch(error){const message=error instanceof UserError?error.message:'조회 결과를 저장하지 못했습니다. 브라우저 저장 공간과 설정을 확인하세요.';try{mutate(next=>({...next,failures:(next.failures||0)+1,last_error:message}));}catch{}status(`${message}${error.code?' ('+error.code+')':''}`,'error');}
  finally{busy=false;render();}
}
async function check(options = {}) {
  if(navigator.locks){await navigator.locks.request(PREFIX+TOOL+'.query',{ifAvailable:true},async lock=>{if(!lock){toast('다른 탭에서 조회 중입니다. 잠시 후 다시 확인하세요.');return;}await performCheck(options);});}
  else await performCheck(options);
}
function showSettings() {
  const c=config,n=c.notification;
  $('api-key').value=apiKey;$('api-key').type='password';$('toggle-key').textContent='표시';$('remember-key').checked=!!localStorage.getItem(KEY);
  $('include-keywords').value=c.search_keywords.join(', ');$('exclude-keywords').value=c.exclude_keywords.join(', ');
  $('min-budget').value=formatBudgetInput(c.min_budget_amount);$('min-budget').setCustomValidity('');if($('retention-weeks'))$('retention-weeks').value=c.retention_weeks;
  if(!IS_BID){$('interval').value=n.interval_seconds/60;$('start-hour').value=n.start_hour;$('end-hour').value=n.end_hour;$('weekdays').checked=n.weekdays_only;$('hours-only').checked=n.business_hours_only;$('sound').checked=n.sound;}
  $('settings-error').textContent='';$('settings-dialog').showModal();
}
function download(content,name,type){const url=URL.createObjectURL(new Blob([content],{type})),link=el('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
$('settings-button').addEventListener('click',showSettings);
document.querySelectorAll('.close-dialog').forEach(button=>button.addEventListener('click',()=>$('settings-dialog').close()));
$('toggle-key').addEventListener('click',()=>{const hidden=$('api-key').type==='password';$('api-key').type=hidden?'text':'password';$('toggle-key').textContent=hidden?'숨김':'표시';});
$('min-budget').addEventListener('input',event=>{
  const input=event.target,left=input.value.slice(0,input.selectionStart??input.value.length).replace(/\D/g,'').length;
  try {
    input.value=formatBudgetInput(input.value);input.setCustomValidity('');
    let caret=0,digits=0;while(caret<input.value.length&&digits<left){if(/\d/.test(input.value[caret]))digits++;caret++;}input.setSelectionRange(caret,caret);
  } catch(error){input.setCustomValidity(error.message);}
});
$('settings-form').addEventListener('submit',event=>{
  event.preventDefault();
  try{
    const notification=IS_BID?config.notification:{interval_seconds:Number($('interval').value)*60,start_hour:Number($('start-hour').value),end_hour:Number($('end-hour').value),weekdays_only:$('weekdays').checked,business_hours_only:$('hours-only').checked,sound:$('sound').checked};
    const next=validateConfig({...config,search_keywords:parseKeywords($('include-keywords').value),exclude_keywords:parseKeywords($('exclude-keywords').value),min_budget_amount:parseBudgetInput($('min-budget').value),retention_weeks:IS_BID?config.retention_weeks:Number($('retention-weeks').value),notification},defaults);
    const key=$('api-key').value.trim();
    localStorage.setItem(CONFIG,JSON.stringify(next));
    if($('remember-key').checked){localStorage.setItem(KEY,key);sessionStorage.removeItem(KEY);}else{sessionStorage.setItem(KEY,key);localStorage.removeItem(KEY);}
    config=next;apiKey=key;commit(prune(latestState(),retentionWeeks()));render();$('api-key').value='';$('settings-dialog').close();status(IS_BID?`설정 저장 완료 · 제외 조건 적용 · 최근 7일 목록 ${activeRecords().length}건`:'설정 저장 완료 · 재확인을 누르면 즉시 조회합니다.');lastAttempt=0;
    try{audio ||= new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{});}catch{}
  }catch(error){$('settings-error').textContent=error instanceof UserError?error.message:'설정을 저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.';}
});
$('check-button').addEventListener('click',()=>{try{audio ||= new(window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{});}catch{}check();});
$('empty-action').addEventListener('click',()=>apiKey?check({includeExisting:!state.initial_sync_pending&&state.last_query_count>0}):showSettings());
$('pause-button')?.addEventListener('click',()=>{try{const next={...config,auto_enabled:!config.auto_enabled};localStorage.setItem(CONFIG,JSON.stringify(next));config=next;render();status(config.auto_enabled?'자동조회를 재개했습니다.':'자동조회를 일시정지했습니다. 재확인은 계속 사용할 수 있습니다.');}catch{toast('설정을 저장하지 못했습니다.');}});
$('new-notice-close').addEventListener('click',()=>$('new-notice-dialog').close());
$('new-notice-dialog').addEventListener('close',()=>pendingNoticeIds.clear());
$('new-notice-view').addEventListener('click',()=>{filter='unread';query='';$('search-input').value='';document.querySelectorAll('[data-filter]').forEach(button=>{const active=button.dataset.filter==='unread';button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});$('new-notice-dialog').close();render();$('list-title').scrollIntoView({block:'start'});});
$('read-selected').addEventListener('click',()=>markRead([...selected]));$('read-all').addEventListener('click',()=>markRead(activeRecords().map(r=>r.id)));
$('delete-button').addEventListener('click',()=>{if(!selected.size)return;try{const count=selected.size;mutate(next=>removeSelected(next,selected));selected.clear();render();toast(`${count}건을 목록에서 삭제했습니다.`);}catch(e){toast(e.message);}});
$('select-all').addEventListener('change',()=>{const checked=$('select-all').checked;for(const r of shownRecords())checked?selected.add(r.id):selected.delete(r.id);render();});
$('search-input').addEventListener('input',event=>{query=event.target.value.trim().toLocaleLowerCase();render();});
document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{filter=button.dataset.filter;document.querySelectorAll('[data-filter]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});render();}));
$('export-button').addEventListener('click',()=>{const records=shownRecords();if(!records.length){toast('현재 표시된 목록이 없습니다.');return;}const rows=[['읽음','발견일시','사업명','수요기관','예산금액(원)',IS_BID?'입찰 마감일시':'의견 마감일시',IS_BID?'입찰공고번호':'사전규격등록번호','업무구분','나라장터 주소'],...records.map(r=>[r.read?'읽음':'신규',fmt(r.detectedAt),r.title,r.organization,r.budget??'',fmt(r.deadline),r.number,r.category,r.number?recordLink(r):''])];download(makeXlsx(rows),`${IS_BID?'나라장터_입찰공고':'나라장터_사전규격'}_${kstDay()}.xlsx`,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');toast(`${records.length}건의 목록을 엑셀로 저장했습니다.`);});
$('backup-button').addEventListener('click',()=>{download(JSON.stringify({format:IS_BID?'saman-bid-web':'saman-prespec-web',tool:TOOL,version:2,state:latestState(),settings:config},null,2),`${IS_BID?'입찰공고':'사전규격'}_목록백업_${kstDay()}.json`,'application/json');toast('API 키를 제외한 목록 백업을 저장했습니다.');});
$('import-button').addEventListener('click',()=>$('import-file').click());
$('import-file').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  try{
    if(file.size>15*1024*1024)throw new UserError('가져올 파일은 15MB 이하여야 합니다.');
    const parsed=JSON.parse(await file.text()),source=parsed.state||parsed;
    if((parsed.tool&&parsed.tool!==TOOL)||(IS_BID&&parsed.format!=='saman-bid-web'))throw new UserError('현재 메뉴와 같은 종류의 목록 백업을 선택하세요.');
    if(!source.records||typeof source.records!=='object'||!Array.isArray(source.events)||source.events.length>100000)throw new UserError('목록 백업 또는 기존 EXE의 monitor_state.json 파일을 선택하세요.');
    const imported=initialState();imported.initial_sync_pending=false;
    for(const e of source.events){if(!e||typeof e.key!=='string'||!source.records[e.key])continue;const raw=source.records[e.key];const r=IS_BID?normalizeBid(raw):raw.title!==undefined?normalize({사업명:raw.title,수요기관:raw.organization,사전규격등록번호:raw.number,예산금액:raw.budget,진행일자:raw.date,의견등록마감일시:raw.deadline,업무구분:raw.category}):normalize(raw);if(!IS_BID&&raw.title!==undefined)r.deadline=raw.deadline||'';if(!r.title)continue;imported.records[r.id]=r;imported.events.push({key:r.id,detected_at:Number.isFinite(Date.parse(e.detected_at))?e.detected_at:new Date().toISOString(),read:!!e.read});}
    const current=latestState(),existing=new Set(current.events.map(e=>e.key));
    for(const e of imported.events)if(!existing.has(e.key)){current.events.push(e);current.records[e.key]=imported.records[e.key];existing.add(e.key);}
    current.known_keys=[...new Set([...current.known_keys,...(source.known_keys||[]).filter(v=>typeof v==='string'),...Object.keys(imported.records)])];current.initial_sync_pending=false;
    if(source.last_success_at&&Number.isFinite(Date.parse(source.last_success_at))&&!current.last_success_at){current.last_success_at=source.last_success_at;if(Number.isInteger(source.last_query_count)&&source.last_query_count>=0)current.last_query_count=source.last_query_count;}
    commit(prune(current,retentionWeeks()));render();toast(`가져오기 완료 · 보관기간 내 목록 ${activeRecords().length}건`);
  }catch(error){toast(error instanceof UserError?error.message:'파일을 읽지 못했습니다. 올바른 JSON 백업을 선택하세요.');}finally{event.target.value='';}
});
async function digestLabel(label){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(PREFIX+'brand:'+label));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function readBrand(){try{const data=loadJson(PREFIX+'brand',null);if(data&&typeof data.label==='string'&&data.label.length<=80&&data.checksum===await digestLabel(data.label))return data.label;}catch{}return DEFAULT_BRAND;}
function showBranding(){$('branding-password').value='';$('branding-value').value=$('brand-label').textContent;$('branding-error').textContent='';$('branding-dialog').showModal();}
$('branding-button').addEventListener('click',showBranding);$('brand-label').addEventListener('dblclick',showBranding);$('close-branding').addEventListener('click',()=>$('branding-dialog').close());
$('branding-form').addEventListener('submit',async event=>{
  event.preventDefault();const button=event.submitter;button.disabled=true;
  try{
    const material=await crypto.subtle.importKey('raw',new TextEncoder().encode($('branding-password').value),'PBKDF2',false,['deriveBits']);
    const hex=hex=>Uint8Array.from(hex.match(/../g),x=>parseInt(x,16));
    const actual=await crypto.subtle.deriveBits({name:'PBKDF2',salt:hex('12e0eaa98a63927bd0473fef7b1d1d89'),iterations:240000,hash:'SHA-256'},material,256);
    const expected=hex('7c31bdcbd837cac63fcbbeadb7e9160a4e052acfcd17c32cac8a06212f577c05');
    let difference=0;new Uint8Array(actual).forEach((v,i)=>difference|=v^expected[i]);if(difference)throw new UserError('암호가 올바르지 않습니다.');
    const label=$('branding-value').value.trim();if(label.length>80||/[\r\n\t]/.test(label))throw new UserError('소속 표기는 줄바꿈 없이 80자 이내로 입력하세요.');
    localStorage.setItem(PREFIX+'brand',JSON.stringify({label,checksum:await digestLabel(label)}));$('brand-label').textContent=label;$('branding-password').value='';$('branding-dialog').close();toast('소속 표기를 변경했습니다.');
  }catch(error){$('branding-error').textContent=error instanceof UserError?error.message:'표기를 저장하지 못했습니다. HTTPS 주소에서 다시 확인하세요.';}finally{button.disabled=false;}
});
window.addEventListener('storage',event=>{try{if(event.key===STORE){state=latestState();render();}if(event.key===CONFIG){config=readConfig();render();}if(event.key===KEY){apiKey=sessionStorage.getItem(KEY)||localStorage.getItem(KEY)||'';render();}if(event.key===PREFIX+'brand')readBrand().then(label=>$('brand-label').textContent=label);}catch{status('다른 탭의 목록을 읽지 못했습니다. 페이지를 새로 고쳐주세요.','error');}});
async function tick(){if(busy)return;try{const next=prune(latestState(),retentionWeeks());if(JSON.stringify(next)!==JSON.stringify(state)){commit(next);render();}else render();if(!IS_BID&&apiKey&&automaticQueryDue(config,lastAttempt))await check();}catch(error){status(error instanceof UserError?error.message:'브라우저 저장 상태를 확인하세요.','error');}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
window.addEventListener('pagehide',()=>{$('api-key').value='';$('branding-password').value='';});
$('brand-label').textContent=await readBrand();
render();if(apiKey)status(state.last_error||(IS_BID?'재확인을 누르면 입찰공고를 수동 조회합니다.':'설정된 조건으로 자동조회 대기 중입니다.'),state.last_error?'error':'');
setInterval(tick,15000);setTimeout(tick,1000);
document.documentElement.dataset.version=VERSION;
if(IS_BID)initBidSearch({getConfig:readConfig,getKey:()=>apiKey,requestKey:showSettings});

window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==window.parent||event.data?.type!=='saman:show-unread')return;filter='unread';query='';$('search-input').value='';document.querySelectorAll('[data-filter]').forEach(button=>{const active=button.dataset.filter==='unread';button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});render();$('list-title').scrollIntoView({block:'start'});});
