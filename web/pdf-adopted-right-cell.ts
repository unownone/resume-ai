import metrics from '../packages/word/native-face-metrics.json' with {type:'json'};
import {historicalPortableFamilies} from '../packages/fonts/historical.ts';
import {exactBundledPdfFace,type PdfFontEvidence} from './pdf-font-review.ts';
import {validatePdfFontResourceEvidence} from './pdf-font-version.ts';
import type {PdfObservedText} from './pdf-visual-evidence.ts';

/** A separately accepted historical face may reproduce the actual measured
 * right-cell interval even when its source version remains uncorroborated.
 * Require complete literal glyph advance agreement and unique source paint
 * binding with the chosen pinned static face. This does NOT identify the
 * original font version or change the independent version evidence rules. */
export function verifyAdoptedPdfRightCellSpan(source:PdfFontEvidence,sourceId:string,span:PdfObservedText,chosen:string,explicitHistoricalFamily:string|undefined){
 if(chosen!==explicitHistoricalFamily||!Object.hasOwn(historicalPortableFamilies,chosen))return;
 const historical=historicalPortableFamilies[chosen],face=span.faceName&&exactBundledPdfFace(span.faceName),raw=source.evidence.rows.find(r=>r.sourceId===sourceId),visual=source.visualEvidence;
 if(!face||!raw||!visual||face.font!==historical.fontFamily||face.weight!==400||!face.italic||!Number.isInteger(span.paintIndex)||span.paintIndex!<0||span.paintIndex!>=20000||
   source.observedFaceNames?.[sourceId]!==span.faceName||visual.rows[sourceId]?.filter(s=>JSON.stringify(s)===JSON.stringify(span)).length!==1||
   source.evidence.rows.filter(r=>r.page===raw.page).flatMap(r=>visual.rows[r.sourceId]??[]).filter(s=>s.text.trim()&&s.paintIndex===span.paintIndex).length!==1)return;
 const binding=visual.paintFontResources?.[raw.page+':'+span.paintIndex],resource=binding&&visual.fontResources?.[binding.resourceKey];
 if(binding?.sourceId!==sourceId||!validatePdfFontResourceEvidence(resource)||resource.page!==raw.page||binding.resourceKey!==resource.page+':'+resource.resourceId||resource.faceName!==span.faceName)return;
 const chosenFace=historical.faces.find(f=>f.weight===400&&f.style==='italic'),geometry=(metrics as Record<string,Record<string,{sha256:string;em:number;glyphs:Record<string,number[]>}>>)[chosen]?.['italic-400'];
 if(!chosenFace||!geometry||geometry.sha256!==chosenFace.sha256||resource.version&&historical.versionId.split('@').at(-1)!==resource.version.version)return;
 const glyphs=[...new Set([...span.text].filter(c=>/\S/u.test(c)))];if(!glyphs.length||glyphs.length>80)return;
 for(const c of glyphs){const found=resource.glyphWidths.filter(g=>g.unicode===c),advance=geometry.glyphs[c]?.[0];if(found.length!==1||advance===undefined||Math.abs(found[0].widthEm-advance/geometry.em)>.00025)return;}
 return {...face,font:chosen};
}
