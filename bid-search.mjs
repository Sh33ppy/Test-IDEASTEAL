import {UserError,kstDay,formatAnnouncementDate} from './core.mjs?v=4.1.2';
import {fetchBidYear,bidYearQuery,bidDetailUrl} from './bids.mjs?v=4.1.2';
import {makeXlsx} from './xlsx.mjs?v=4.1.2';

export function initBidSearch({getConfig,getKey,requestKey}){
  const $=id=>document.getElementById(id),dialog=$('bid-history-dialog'),money=new Intl.NumberFormat('ko-KR');
  const node=(tag,text,cls='')=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
  let controller=null,rows=[],completedQuery=null;
  $('bid-history-year').value=kstDay().slice(0,4);$('bid-history-year').max=kstDay().slice(0,4);
  function status(message,error=false){$('bid-history-status').textContent=message;$('bid-history-status').classList.toggle('error',error);}
  function range(){try{const value=bidYearQuery({keyword:$('bid-history-keyword').value||'조회',year:$('bid-history-year').value});$('bid-history-range').textContent=`조회기간: ${value.start} ~ ${value.end}`;}catch{$('bid-history-range').textContent='조회 연도를 확인하세요.';}}
  function busy(value){for(const id of ['bid-history-keyword','bid-history-year','bid-history-conditions','bid-history-search'])$(id).disabled=value;$('bid-history-cancel').hidden=!value;$('bid-history-export').disabled=value||!rows.length;}
  function render(){
    const fragment=document.createDocumentFragment();
    for(const row of rows){
      const tr=node('tr');tr.tabIndex=0;
      const title=node('td'),link=node('a',row.title,'record-title');link.href=bidDetailUrl(row);link.target='_blank';link.rel='noopener noreferrer';title.append(link,node('span',`공고 일시 ${formatAnnouncementDate(row.date)}`,'record-subtitle'));
      tr.append(title,node('td',row.organization||'—'),node('td',row.budget===null?'미제공':money.format(row.budget)+' 원','numeric'),node('td',formatAnnouncementDate(row.deadline),'deadline'),node('td',row.number,'number-cell'));
      const open=()=>window.open(bidDetailUrl(row),'_blank','noopener,noreferrer');tr.addEventListener('dblclick',event=>{if(!event.target.closest('a'))open();});tr.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target===tr)open();});fragment.append(tr);
    }
    $('bid-history-rows').replaceChildren(fragment);$('bid-history-count').textContent=money.format(rows.length)+'건';$('bid-history-empty').hidden=!!rows.length;$('bid-history-export').disabled=!!controller||!rows.length;
    $('bid-history-result-title').textContent=completedQuery?`${completedQuery.year}년 · ${completedQuery.keyword} 검색 결과`:'연도별 용역 검색 결과';
  }
  $('bid-history-button').addEventListener('click',()=>{range();dialog.showModal();});
  $('bid-history-close').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>controller?.abort());
  $('bid-history-year').addEventListener('input',range);$('bid-history-cancel').addEventListener('click',()=>controller?.abort());
  $('bid-history-form').addEventListener('submit',async event=>{
    event.preventDefault();if(controller)return;
    const key=getKey();if(!key.trim()){dialog.close();requestKey();return;}
    const input={keyword:$('bid-history-keyword').value,year:$('bid-history-year').value,applyFilters:$('bid-history-conditions').checked};
    try{bidYearQuery(input);}catch(error){status(error.message,true);return;}
    controller=new AbortController();busy(true);status('선택한 연도의 용역 입찰공고를 조회하고 있습니다.');
    try{
      const result=await fetchBidYear(getConfig(),key,input,{signal:controller.signal,progress:({day,end,index,ranges,loaded})=>status(`${index} / ${ranges} 구간 조회 중 · ${day} ~ ${end} · 현재 ${money.format(loaded)}건`)});
      rows=result.records;completedQuery=result;render();status(`조회 완료 · ${result.start} ~ ${result.end} · 조건에 맞는 공고 ${money.format(rows.length)}건`);$('bid-history-empty').textContent='선택한 연도에 검색 조건과 일치하는 용역 공고가 없습니다.';
    }catch(error){status((error instanceof UserError?error.message:'조회에 실패했습니다. 잠시 후 다시 검색하세요.')+(completedQuery?' 이전 검색 결과를 유지합니다.':''),true);}
    finally{controller=null;busy(false);}
  });
  $('bid-history-export').addEventListener('click',()=>{
    if(!rows.length||!completedQuery)return;
    const data=[['사업명','공고 일시','수요기관','예산금액(원)','입찰 마감일시','입찰공고번호','나라장터 주소'],...rows.map(r=>[r.title,formatAnnouncementDate(r.date),r.organization,r.budget??'',formatAnnouncementDate(r.deadline),r.number,bidDetailUrl(r)])];
    const url=URL.createObjectURL(new Blob([makeXlsx(data)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),link=node('a');link.href=url;link.download=`입찰공고_연도검색_${completedQuery.year}_${kstDay()}.xlsx`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
  });
  range();render();
}
