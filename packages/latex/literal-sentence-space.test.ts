import test from "node:test";
import assert from "node:assert/strict";
import {proveLiteralSentenceSpaces} from "./literal-sentence-space.ts";
test("literal lowercase period and uppercase next sentence identify only existing space",()=>{
 const text="Mapped evidence. Created reports.";
 assert.deepEqual(proveLiteralSentenceSpaces(text,[{text}]),[16]);
 assert.deepEqual(proveLiteralSentenceSpaces("Mapped evidence.\\space Created reports.",[{text}]),[]);
 assert.deepEqual(proveLiteralSentenceSpaces("Mapped evidence.\n\nCreated reports.",[{text}]),[]);
 assert.deepEqual(proveLiteralSentenceSpaces(text,[{text,bold:true}]),[]);
 assert.deepEqual(proveLiteralSentenceSpaces("Mapped evidence. created reports.",[{text:"Mapped evidence. created reports."}]),[]);
});
