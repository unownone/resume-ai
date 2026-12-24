import {test} from "node:test";
import assert from "node:assert/strict";
import {createMatrixNavigationGuard} from "./matrix-navigation-guard.mjs";
test("same-document history updates and explicitly intended saved reload do not trigger full-document import failure",async()=>{
 const guard=createMatrixNavigationGuard();
 guard.documentRequest("http://127.0.0.1:5280/resumes");
 guard.setPhase("import-review");
 guard.record("main-frame","http://127.0.0.1:5280/resumes/editor");
 guard.setPhase("saving");
 guard.setPhase("intentional-saved-reload");
 guard.documentRequest("http://127.0.0.1:5280/resumes/editor");
 guard.setPhase("export");
 assert.equal(await guard.watch(Promise.resolve("saved")), "saved");
 assert.equal(guard.diagnostic.unexpected,null);
});
test("unexpected same-URL real document reload fails fast and preserves diagnostic even when later resource events flood",async()=>{
 const guard=createMatrixNavigationGuard();guard.setPhase("import-review");
 guard.record("vite-hmr",'{"type":"full-reload","path":"*"}');
 const result=guard.watch(new Promise(()=>{}));
 guard.documentRequest("http://127.0.0.1:5280/resumes");
 await assert.rejects(result,/Unexpected full-document navigation during import-review/);
 for(let i=0;i<200;i++)guard.record("request-failed","fixture-request-"+i);
 assert.deepEqual(guard.diagnostic.unexpected,{phase:"import-review",url:"http://127.0.0.1:5280/resumes"});
 assert.equal(guard.diagnostic.events.length,96);
 assert(guard.diagnostic.navigationHistory.some(e=>e.kind==="vite-hmr"));
});
test("an ordinary source parser failure is preserved without navigation or retry",async()=>{
 const guard=createMatrixNavigationGuard();guard.setPhase("import-review");
 await assert.rejects(guard.watch(Promise.reject(Error("source import blocked"))),/source import blocked/);
 assert.equal(guard.diagnostic.unexpected,null);
});
