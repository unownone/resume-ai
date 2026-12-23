import test from "node:test";
import assert from "node:assert/strict";
import {collectTexMarkerMeasurements} from "./measure-tex-marker.ts";
import type {TexItemizeProposal} from "./tex-itemize-review.ts";
const proposal:TexItemizeProposal={listId:"list",blockIds:["a","b"],sourceIds:["r1","r2"],marker:"bullet",font:"Inter",sizePt:9.9626,weight:400,italic:false,bodyIndentPt:13.9477,labelGapPt:4.9813};
const glyph={font:"Inter",sizePt:9.9626,weight:400,italic:false,glyph:"•",widthPt:5.25};
test("marker measurements require identical witnesses across every exact list member",()=>{
 assert.deepEqual(collectTexMarkerMeasurements([proposal],[{id:"a",markerGlyph:glyph},{id:"b",markerGlyph:glyph}]),[{listId:"list",...glyph}]);
 for(const bad of [[{id:"a",markerGlyph:glyph}],[{id:"a",markerGlyph:glyph},{id:"a",markerGlyph:glyph},{id:"b",markerGlyph:glyph}],[{id:"a",markerGlyph:glyph},{id:"b",markerGlyph:{...glyph,widthPt:5.5}}],[{id:"a",markerGlyph:glyph},{id:"b"}]]){
 assert.deepEqual(collectTexMarkerMeasurements([proposal],bad),[]);
 }
});
