export const WORKSPACE_VERSION='4.1.2';
export const TOOLS=[
  {id:'prespec',name:'나라장터 사전규격',short:'사전규격',file:'prespec.html'},
  {id:'bids',name:'나라장터 입찰공고',short:'입찰공고',file:'bids.html'},
  {id:'contracts',name:'계약검색',short:'계약검색',file:'contracts.html'},
  {id:'demo',name:'가짜',short:'가짜',file:'demo.html'}
];
export function alertStoreKey(tool){return tool==='bids'?'saman.bid.web.v1.state':'saman.prespec.web.v2.state';}
