import {UserError,clean,parseDate,matches,kstDay,offsetDay,parseResponse} from './core.mjs?v=3.0.1';
export const BID_API_URL='https://apis.data.go.kr/1230000/ad/BidPublicInfoService02/getBidPblancListInfoServc02';
export const BID_GUIDE='https://www.data.go.kr/data/15129394/openapi.do';
const pick=(item,...keys)=>clean(keys.map(k=>item[k]).find(v=>v!==undefined&&v!==null&&v!==''));
export function bidDetailUrl(record){
  try{const url=new URL(record.link);if(['www.g2b.go.kr','g2b.go.kr'].includes(url.hostname)&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password){url.protocol='https:';return url.href;}}catch{}
  return 'https://www.g2b.go.kr/link/PNPE027_01/single/?'+new URLSearchParams({bidPbancNo:record.number||'',bidPbancOrd:record.order||'000'});
}
export function normalizeBid(item){
  const number=pick(item,'bidNtceNo','number'),order=pick(item,'bidNtceOrd','order')||'000';
  const title=pick(item,'bidNtceNm','title'),category=pick(item,'srvceDivNm','bsnsDivNm','category');
  const amount=pick(item,'asignBdgtAmt','presmptPrce','budget').replace(/[^\d.]/g,'');
  const record={id:`bid:${number}:${order}`,number,order,title,organization:pick(item,'dminsttNm','organization'),announcer:pick(item,'ntceInsttNm','announcer'),
    category:/기술/.test(category)?'기술용역':/일반/.test(category)?'일반용역':/설계|감리|엔지니어링|건설사업관리/.test(title)?'기술용역':'일반용역',
    budget:amount&&Number.isFinite(Number(amount))?Math.floor(Number(amount)):null,date:parseDate(pick(item,'bidNtceDt','rgstDt','date')),deadline:parseDate(pick(item,'bidClseDt','deadline')),link:pick(item,'bidNtceDtlUrl','bidNtceUrl','link')};
  record.link=bidDetailUrl(record);return record;
}
export function visibleBidRecords(records,config){
  const timestamp=value=>{const time=Date.parse(value);return Number.isFinite(time)?time:-Infinity;};
  return records.filter(record=>matches(record,config)).sort((a,b)=>{
    const left=timestamp(a.date),right=timestamp(b.date);
    if(left!==right)return right-left;
    return String(b.number||'').localeCompare(String(a.number||''),'en',{numeric:true})
      ||String(b.order||'').localeCompare(String(a.order||''),'en',{numeric:true})
      ||String(b.id||'').localeCompare(String(a.id||''),'en',{numeric:true});
  });
}
export async function fetchBidRecords(config,key,state,{fetchImpl=fetch,now=new Date(),progress=()=>{},signal}={}){
  if(!key.trim())throw new UserError('설정에서 공공데이터포털 API 인증키를 입력하세요.','KEY_MISSING');
  let decoded;try{decoded=decodeURIComponent(key.trim());}catch{throw new UserError('인증키 형식을 확인하세요.','KEY_FORMAT');}
  const today=kstDay(now),last=state.last_success_at?kstDay(new Date(state.last_success_at)):today;
  const start=offsetDay(last>today?today:last,-3),all=new Map();let requests=0;
  for(let day=start;day<=today;day=offsetDay(day,7)){
    const end=offsetDay(day,6)>today?today:offsetDay(day,6);
    for(let page=1;;page++){
      if(page>1000)throw new UserError('조회 결과가 너무 많습니다. 조회 이력을 점검하세요.');
      const url=new URL(BID_API_URL);url.search=new URLSearchParams({serviceKey:decoded,type:'json',inqryDiv:'1',inqryBgnDt:day.replaceAll('-','')+'0000',inqryEndDt:end.replaceAll('-','')+'2359',pageNo:String(page),numOfRows:'999'});
      progress({requests:++requests,page,day});let response;
      try{response=await fetchImpl(url,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(35000)]):AbortSignal.timeout(35000),credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});}catch{throw new UserError(signal?.aborted?'조회가 취소되었습니다.':'입찰공고 API 연결에 실패했습니다. 인터넷·방화벽을 확인하세요.','API_CONNECTION');}
      let parsed;
      try{parsed=parseResponse(await response.text(),response.status);}catch(error){if(['API_20','API_30'].includes(error.code))throw new UserError('입찰공고정보서비스의 활용신청·승인 상태와 인증키를 확인하세요. 설정에서 해당 서비스 신청 화면을 열 수 있습니다.',error.code);throw error;}
      for(const item of parsed.items){const r=normalizeBid(item);if(r.number&&matches(r,config))all.set(r.id,r);}
      if(!parsed.items.length||page*999>=parsed.total)break;
    }
  }
  return [...all.values()];
}
