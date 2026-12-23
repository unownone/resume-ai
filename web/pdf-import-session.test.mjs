import test from "node:test";
import assert from "node:assert/strict";
import {extractBrowserPdfEvidence} from "./pdf-import.ts";
const base={evidence:{format:"pdf",rows:[{sourceId:"pdf-row-1",page:1,kind:"paragraph",runs:[{text:"Fictional"}]}]},
  pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:[{sourceId:"pdf-row-1",bbox:[20,30,60,40]}]}],warnings:[]};
const verified={...base,visualEvidence:{pages:[{page:1,elements:[],complete:true}],rows:{"pdf-row-1":[{text:"Fictional",start:0,end:9,bbox:[20,30,60,40],color:"#123456"}]}}};
async function withWorker(deliver,work){
  const original=globalThis.Worker,instances=[];
  globalThis.Worker=class{
    requests=[];terminations=0;
    constructor(){instances.push(this);}
    postMessage(req,transfer){
      assert.equal(transfer[0],req.bytes);
      this.requests.push(req);
      queueMicrotask(()=>{const result=deliver(req);if(result)this.onmessage?.({data:result});});
    }
    terminate(){this.terminations++;}
  };
  try{await work(instances);}finally{globalThis.Worker=original;}
}
const file=new File(["%PDF-test"],"fictional.pdf",{type:"application/pdf"});
test("one file owns one disposable worker and two independently timed requests",async()=>{
  await withWorker(req=>({id:req.id,ok:true,value:req.id===1?base:verified}),async instances=>{
    const result=await extractBrowserPdfEvidence(file);
    assert.equal(instances.length,1);
    assert.deepEqual(instances[0].requests.map(r=>[r.id,r.readFontNames]),[[1,false],[2,true]]);
    assert.notEqual(instances[0].requests[0].bytes,instances[0].requests[1].bytes);
    assert.equal(instances[0].terminations,1);
    assert.equal(result.visualEvidence.rows["pdf-row-1"][0].color,"#123456");
  });
});
test("optional response failure retains text and disposes the worker; no stale metadata",async()=>{
  await withWorker(req=>req.id===1?{id:1,ok:true,value:base}:{id:1,ok:true,value:verified},async instances=>{
    const result=await extractBrowserPdfEvidence(file);
    assert.deepEqual(result.evidence,base.evidence);assert.equal(result.visualEvidence,undefined);
    assert.ok(result.warnings.some(w=>w.code==="source_visual_metadata_unavailable"));
    assert.equal(instances[0].terminations,1);
  });
});
test("abort terminates even while the optional parse is in flight",async()=>{
  const controller=new AbortController();
  await withWorker(req=>{if(req.id===1)return {id:1,ok:true,value:base};controller.abort();},async instances=>{
    await assert.rejects(extractBrowserPdfEvidence(file,{signal:controller.signal}),error=>error.name==="AbortError");
    assert.deepEqual(instances[0].requests.map(r=>r.id),[1,2]);assert.equal(instances[0].terminations,1);
  });
});
