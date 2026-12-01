import {TOOLS,WORKSPACE_VERSION} from './tools.mjs?v=3.1.0';
const frames=new Map();let active='';let pending=null;
const navigation=document.getElementById('tool-navigation'),stage=document.getElementById('tool-stage');
const allowed=new Map(TOOLS.map(tool=>[tool.id,tool]));
for(const tool of TOOLS){const button=document.createElement('button');button.type='button';button.className='tool-button';button.dataset.tool=tool.id;button.setAttribute('aria-label',tool.name);button.textContent=tool.name;button.addEventListener('click',()=>selectTool(tool.id,true));navigation.append(button);}
function selectTool(id,updateHash=false){
  const tool=allowed.get(id)||TOOLS[0];active=tool.id;
  if(!frames.has(active)){const frame=document.createElement('iframe');frame.className='tool-frame';frame.title=tool.name;frame.src='./'+tool.file+'?v='+WORKSPACE_VERSION;frame.dataset.tool=active;frames.set(active,frame);stage.append(frame);}
  for(const [name,frame]of frames)frame.hidden=name!==active;
  for(const button of navigation.querySelectorAll('button')){const selected=button.dataset.tool===active;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));}
  document.title=tool.name+' · 삼안 업무 도구';
  if(updateHash&&location.hash!=='#'+active)history.replaceState(null,'','#'+active);
}
window.addEventListener('hashchange',()=>selectTool(location.hash.slice(1)));
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.data?.type!=='saman:new-notices')return;
  const data=event.data,frame=frames.get(data.tool);
  if(!frame||frame.contentWindow!==event.source||!allowed.has(data.tool)||!Number.isSafeInteger(data.count)||data.count<1||data.count>100000)return;
  const titles=Array.isArray(data.titles)?data.titles.filter(v=>typeof v==='string').slice(0,3):[];
  pending=data.tool;
  document.getElementById('workspace-alarm-message').textContent=`${allowed.get(data.tool).name}에서 신규 공고 ${data.count.toLocaleString('ko-KR')}건을 찾았습니다.`;
  const list=document.getElementById('workspace-alarm-list');list.replaceChildren(...titles.map(title=>{const li=document.createElement('li');li.textContent=title.slice(0,1000);return li;}));
  const dialog=document.getElementById('workspace-alarm');if(!dialog.open)dialog.showModal();
});
document.getElementById('workspace-alarm-close').addEventListener('click',()=>document.getElementById('workspace-alarm').close());
document.getElementById('workspace-alarm-view').addEventListener('click',()=>{if(pending){selectTool(pending,true);frames.get(pending).contentWindow.postMessage({type:'saman:show-unread'},location.origin);}document.getElementById('workspace-alarm').close();});
selectTool(location.hash.slice(1));
