export const API_URL = 'https://apis.data.go.kr/1230000/ao/HrcspSsstndrdInfoService/getPublicPrcureThngInfoServc';
export const DEFAULT_BRAND = '도화 조경부';
export const VERSION = '4.1.2';
export class UserError extends Error { constructor(message, code = '') { super(message); this.code = code; } }
export const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
const pick = (item, ...keys) => clean(keys.map(k => item[k]).find(v => v !== undefined && v !== null && v !== ''));
export const kstDay = (now = new Date()) => new Date(+now + 9 * 3600000).toISOString().slice(0, 10);
export const offsetDay = (day, days) => new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
export function parseDate(value) {
  const d = clean(value).replace(/\D/g, '');
  if (d.length < 8) return '';
  const day = `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`;
  if (!Number.isFinite(Date.parse(day + 'T00:00:00Z'))) return '';
  return d.length >= 12 ? `${day}T${d.slice(8,10)}:${d.slice(10,12)}:00+09:00` : day;
}
export function formatAnnouncementDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '미제공';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value} (시간 미제공)`;
  return new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false }).format(new Date(value));
}
export function formatBudgetInput(value) {
  const digits=String(value??'').trim().replaceAll(',','');
  if (!/^\d*$/.test(digits)) throw new UserError('최소 예산금액은 0 이상의 정수로 입력하세요.');
  return digits.replace(/^0+(?=\d)/,'').replace(/\B(?=(\d{3})+(?!\d))/g,',');
}
export function parseBudgetInput(value) {
  const digits=String(value??'').trim().replaceAll(',','');
  if (!/^\d+$/.test(digits)) throw new UserError('최소 예산금액은 0 이상의 정수로 입력하세요.');
  const amount=Number(digits);
  if (!Number.isSafeInteger(amount)||amount>1e15) throw new UserError('최소 예산금액을 확인하세요.');
  return amount;
}
export function normalize(item) {
  const title = pick(item, 'prdctClsfcNoNm', 'specNm', 'bidNtceNm', '사업명');
  const organization = pick(item, 'dminsttNm', 'rlDminsttNm', 'demandInsttNm', '수요기관');
  const number = pick(item, 'bfSpecRgstNo', 'bfSpecRegNo', 'preSpecRgstNo', 'preSpecRegNo', 'preSpecNo', '사전규격등록번호');
  const date = parseDate(pick(item, 'bfSpecRgstDt', 'rgstDt', 'rlsDt', 'registDt', '공고일시', '진행일자'));
  const amount = pick(item, 'asignBdgtAmt', 'bdgtAmt', 'budgetAmt', '예산금액').replace(/[^\d.]/g, '');
  return { id: number ? `spec:${number}` : `seed:${JSON.stringify([title, organization, date])}`, number, title, organization,
    announcer: pick(item, 'orderInsttNm', 'ntceInsttNm', '공고기관'),
    category: pick(item, 'bsnsDivNm', 'bizDivNm', 'bfSpecBsnsDivNm', 'bsnsSeNm', '업무구분') || (/설계|감리|건설사업관리/.test(title) ? '기술용역' : '일반용역'),
    budget: amount && Number.isFinite(Number(amount)) ? Math.floor(Number(amount)) : null, date,
    deadline: parseDate(pick(item, 'opninRgstClseDt', 'opninRgstClseDttm', 'opninRgstEndDt', 'opninRgstClseDate', 'opinionRgstClseDt', 'opinionRegistClseDt', '의견등록 마감일시')) };
}
export function matches(r, c) {
  const compactTitle=String(r.title||'').replace(/\s+/g,'');
  return !!r.title && (r.budget === null || r.budget >= c.min_budget_amount)
    && (!c.search_keywords.length || c.search_keywords.some(k => r.title.includes(k)))
    && !c.exclude_keywords.some(k => compactTitle.includes(k.replace(/\s+/g,'')))
    && (!c.business_categories.length || c.business_categories.some(k => r.category.includes(k)));
}
export const parseKeywords=value=>String(value??'').split(/[,，;\r\n]+/).map(v=>v.trim()).filter(Boolean);
export const initialState = () => ({ version: 2, records: {}, events: [], known_keys: [], initial_sync_pending: true, last_success_at: null, last_query_count: 0, failures: 0, last_error: '' });
export function validState(value) {
  return value && value.version === 2 && value.records && typeof value.records === 'object' && !Array.isArray(value.records)
    && Array.isArray(value.events) && value.events.length <= 100000 && value.events.every(e => e && typeof e.key === 'string' && typeof e.detected_at === 'string')
    && Array.isArray(value.known_keys) && value.known_keys.every(v => typeof v === 'string');
}
export function prune(state, weeks, now = new Date()) {
  const result = structuredClone(state), cutoff = +now - weeks * 7 * 86400000;
  result.known_keys = [...new Set([...result.known_keys, ...Object.keys(result.records), ...result.events.map(e => e.key)])];
  result.events = result.events.filter(e => !Number.isFinite(Date.parse(e.detected_at)) || Date.parse(e.detected_at) > cutoff);
  const active = new Set(result.events.map(e => e.key));
  result.records = Object.fromEntries(Object.entries(result.records).filter(([id]) => active.has(id)));
  return result;
}
export function merge(state, incoming, weeks, now = new Date(), { includeExisting = false } = {}) {
  const result = prune(state, weeks, now), known = new Set(result.known_keys), active = new Set(result.events.map(e => e.key));
  const baseline = !!result.initial_sync_pending, silent = baseline || includeExisting, newKeys=[]; let added = 0, loaded = 0;
  for (const r of incoming) {
    // Existing IDs stay hidden after deletion/expiry unless the user explicitly reloads them.
    if (!active.has(r.id) && (!known.has(r.id) || silent)) {
      result.events.push({ key: r.id, detected_at: now.toISOString(), read: silent });
      active.add(r.id); loaded++; if (!silent) { added++; newKeys.push(r.id); }
    }
    known.add(r.id); if (active.has(r.id)) result.records[r.id] = r;
  }
  Object.assign(result, { known_keys: [...known], initial_sync_pending: false, last_success_at: now.toISOString(), last_query_count: incoming.length, failures: 0, last_error: '' });
  return { state: result, added, baseline, loaded, newKeys };
}
export function removeSelected(state, ids) {
  const next = structuredClone(state), selected = new Set(ids);
  next.known_keys = [...new Set([...next.known_keys, ...Object.keys(next.records)])];
  next.events = next.events.filter(e => !selected.has(e.key));
  for (const id of selected) delete next.records[id];
  return next;
}
export function migrateConfig(input, defaults) {
  const next=structuredClone(input);
  if ((next.notification_defaults_revision||0)<defaults.notification_defaults_revision) {
    if (next.notification?.interval_seconds===300) next.notification.interval_seconds=defaults.notification.interval_seconds;
    next.notification_defaults_revision=defaults.notification_defaults_revision;
  }
  return next;
}
export function validateConfig(input, defaults) {
  const c = structuredClone(defaults);
  for (const name of ['search_keywords','exclude_keywords']) {
    if (!Array.isArray(input[name]) || input[name].some(v => typeof v !== 'string')) throw new UserError('검색어는 100개 이내, 각 80자 이내로 입력하세요.');
    c[name] = [...new Set(input[name].flatMap(parseKeywords))];
    if(c[name].length>100||c[name].some(v=>v.length>80))throw new UserError('검색어는 100개 이내, 각 80자 이내로 입력하세요.');
  }
  if (!Number.isSafeInteger(input.min_budget_amount) || input.min_budget_amount < 0 || input.min_budget_amount > 1e15) throw new UserError('최소 예산을 올바르게 입력하세요.');
  if (!Number.isInteger(input.retention_weeks) || input.retention_weeks < 1 || input.retention_weeks > 520) throw new UserError('보관기간은 1~520주로 입력하세요.');
  const n = input.notification;
  if (!n || !Number.isInteger(n.interval_seconds) || n.interval_seconds < 60 || n.interval_seconds > 86400 || !Number.isInteger(n.start_hour) || !Number.isInteger(n.end_hour) || n.start_hour < 0 || n.end_hour > 24 || n.start_hour >= n.end_hour) throw new UserError('조회 간격은 1~1,440분, 시작·종료는 0~24시 범위로 입력하세요.');
  c.notification = { ...c.notification, interval_seconds: n.interval_seconds, start_hour: n.start_hour, end_hour: n.end_hour, weekdays_only: !!n.weekdays_only, business_hours_only: !!n.business_hours_only, sound: !!n.sound };
  c.retention_weeks = input.retention_weeks; c.min_budget_amount = input.min_budget_amount;
  c.auto_enabled = input.auto_enabled !== false;
  delete c.api_key; delete c.search_keyword; delete c.seed_excel;
  return c;
}
export function inSchedule(c, now = new Date()) {
  const d = new Date(+now + 9 * 3600000), n = c.notification;
  return c.auto_enabled !== false && (!n.weekdays_only || ![0,6].includes(d.getUTCDay())) && (!n.business_hours_only || (d.getUTCHours() >= n.start_hour && d.getUTCHours() < n.end_hour));
}
export function automaticQueryDue(config, lastAttempt, now = Date.now()) {
  return inSchedule(config,new Date(now)) && now-lastAttempt >= config.notification.interval_seconds*1000;
}
const ERRORS = { '20':'사전규격정보서비스의 활용신청·승인 상태를 확인하세요.', '22':'일일 API 호출 한도를 초과했습니다.', '23':'초당 API 호출 한도를 초과했습니다. 잠시 후 재확인하세요.', '29':'API에서 현재 네트워크 IP를 차단했습니다.', '30':'인증키가 등록되지 않았습니다. 키와 사전규격정보서비스의 활용신청을 확인하세요.', '31':'API 이용 기간이 만료되었습니다. 공공데이터포털에서 갱신하세요.', '10':'API 조회 조건이 올바르지 않습니다.' };
export function parseResponse(raw, status = 200) {
  let data;
  try { data = JSON.parse(raw); }
  catch { const code = raw.match(/<(?:returnReasonCode|resultCode)>\s*([^<]+)</i)?.[1]?.trim(); throw new UserError(ERRORS[code] || 'API 응답을 처리할 수 없습니다. 서비스 상태와 인증키를 확인하세요.', code ? `API_${code}` : 'API_FORMAT'); }
  const header = data.OpenAPI_ServiceResponse?.cmmMsgHeader || data.response?.header;
  const code = String(header?.returnReasonCode ?? header?.resultCode ?? '');
  if (code && !['00','0'].includes(code)) throw new UserError(ERRORS[code] || '공공데이터 API에서 오류가 발생했습니다.', `API_${code.replace(/[^\d]/g, '').slice(0,3)}`);
  if (status < 200 || status >= 300 || !data.response?.body) throw new UserError('공공데이터 서버 응답이 올바르지 않습니다.', 'API_HTTP');
  const body = data.response.body; let items = body.items?.item ?? body.items ?? [];
  if (typeof items === 'string') items = []; if (!Array.isArray(items)) items = [items];
  return { items: items.filter(v => v && typeof v === 'object'), total: Number(body.totalCount || 0) };
}
export async function fetchRecords(c, key, state, { fetchImpl = fetch, now = new Date(), progress = () => {}, signal } = {}) {
  if (!key.trim()) throw new UserError('설정에서 공공데이터포털 API 인증키를 입력하세요.', 'KEY_MISSING');
  let decoded;
  try { decoded = decodeURIComponent(key.trim()); } catch { throw new UserError('인증키의 형식을 확인하세요.', 'KEY_FORMAT'); }
  const today = kstDay(now), last = state.last_success_at ? kstDay(new Date(state.last_success_at)) : today;
  const start = offsetDay(last > today ? today : last, -3), all = new Map(); let requests = 0;
  for (let day = start; day <= today; day = offsetDay(day, 15)) {
    const end = offsetDay(day,14) > today ? today : offsetDay(day,14);
    for (let page = 1; ; page++) {
      if (page > 1000) throw new UserError('조회 결과가 너무 많습니다. 조회 이력을 점검하세요.');
      const url = new URL(API_URL);
      url.search = new URLSearchParams({ serviceKey: decoded, type:'json', inqryDiv:'1', inqryBgnDt:day.replaceAll('-','')+'0000', inqryEndDt:end.replaceAll('-','')+'2359', numOfRows:'999', pageNo:String(page) });
      progress({ requests: ++requests, page, day });
      let response;
      try { response = await fetchImpl(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(35000)]) : AbortSignal.timeout(35000), referrerPolicy:'no-referrer', credentials:'omit', cache:'no-store' }); }
      catch { if (signal?.aborted) throw new UserError('조회가 취소되었습니다.', 'CANCELLED'); throw new UserError('API 연결에 실패했습니다. 인터넷·방화벽·브라우저의 외부 연결 차단 여부를 확인하세요.', 'API_CONNECTION'); }
      let raw;
      try { raw = await response.text(); } catch { throw new UserError('API 응답을 받지 못했습니다. 다시 조회하세요.', 'API_CONNECTION'); }
      const { items, total } = parseResponse(raw, response.status);
      for (const item of items) { const r = normalize(item); if (matches(r,c)) all.set(r.id,r); }
      if (!items.length || page * 999 >= total) break;
    }
  }
  return [...all.values()];
}
export const detailUrl = number => 'https://www.g2b.go.kr/link/PRVA004_02/?' + new URLSearchParams({ bfSpecRegNo: number });
