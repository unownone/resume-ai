/** Local fictional matrix diagnostics. Explicit document navigation differs
 * from normal same-document SPA history updates. Never restart a failed
 * import or hide the failure behind a second attempt. */
export function createMatrixNavigationGuard(){
 const events=[],navigationHistory=[],began=performance.now();let phase="initial",unexpected,signal;
 const failed=new Promise(resolve=>{signal=resolve});
 const record=(kind,value)=>{
  const data=typeof value==="string"?value.slice(0,1800):value;
  const entry={elapsedMs:Math.round(performance.now()-began),phase,kind,value:data};
  events.push(entry);
  if(["document-request","main-frame","document-response","vite-hmr","phase"].includes(kind)){navigationHistory.push(entry);if(navigationHistory.length>32)navigationHistory.shift();}
  if(events.length>96)events.shift();
 };
 const documentRequest=url=>{
  record("document-request",url);
  if((phase==="import-review"||phase==="saving")&&!unexpected){
   unexpected={phase,url};signal(unexpected);
  }
 };
 return {
  record,documentRequest,setPhase(next){phase=next;record("phase",next);},
  get diagnostic(){return {phase,unexpected:unexpected??null,events:[...events],navigationHistory:[...navigationHistory]};},
  /** Promise race uses a permanently fulfilled notification, not a detached
   * rejecting promise which could emit unhandled rejection before capture. */
  async watch(work){
   const result=await Promise.race([Promise.resolve(work).then(value=>({value})),failed.then(navigation=>({navigation}))]);
   if(result.navigation)throw new Error("Unexpected full-document navigation during "+result.navigation.phase+": "+result.navigation.url);
   return result.value;
  },
 };
}
