import {test} from "node:test";
import assert from "node:assert/strict";
import {verifiedNaturalWordSize} from "./measure-natural-words.ts";

test("model physical fractional points survive CSSOM serialization, not a rounded replacement",()=>{
 assert.equal(verifiedNaturalWordSize("9.9626",13.2835),9.9626);
 assert.equal(verifiedNaturalWordSize("9.96",13.28),9.96);
 assert.notEqual(verifiedNaturalWordSize("9.96",13.28),9.9626);
 assert.equal(verifiedNaturalWordSize(undefined,13.2835),undefined);
 assert.equal(verifiedNaturalWordSize("9.9626",13.27),undefined);
 assert.equal(verifiedNaturalWordSize("9.9626",NaN),undefined);
 assert.equal(verifiedNaturalWordSize("NaN",13.2835),undefined);
 assert.equal(verifiedNaturalWordSize("25",100/3),undefined);
});
