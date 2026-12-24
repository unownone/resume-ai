import {firstDisplayGeometrySha256,firstDisplayNodeSha256} from "../../packages/domain/flow-layout.ts";

/** A narrow native regression of the fictional 10y source's first display
 * pair. Source baselines were independently measured from its pinned PDF.
 * Remaining content is synthetic; this is not a full-corpus pass. */
export function reviewedLeadingFixture(){
 const children=[
   {id:"title",type:"paragraph",text:"JORDAN EXAMPLE",typography:{font:"Raleway",size:24.787050247192383,weight:700,lineHeight:1,spaceBefore:0,color:"#192b3b"}},
   {id:"subtitle",type:"paragraph",text:"Senior Financial Operations Lead",typography:{font:"Noto Sans",size:14.346199989318848,weight:400,lineHeight:1,spaceBefore:0,color:"#192b3b"}},
   {id:"contact",type:"paragraph",text:"jordan@example.test",typography:{font:"Noto Sans",size:9.962639808654785,weight:400,lineHeight:1,spaceBefore:0,color:"#175b83"},richText:[{text:"jordan@example.test",href:"mailto:jordan@example.test"}]},
   {id:"left",type:"paragraph",text:"Example expertise"},
   {id:"right",type:"paragraph",text:"Example profile"},
 ];
 const design={paper:"A4",marginTop:14,marginBottom:16,marginLeft:15,marginRight:15,margin:15,font:"Noto Sans",size:9.962639808654785,gap:2,align:"left"};
 const segment={mode:"columns",lead:["title","subtitle","contact"],left:["left"],right:["right"],leftFraction:.27,gutterPt:20,readingOrder:"left-first",newPage:false,topInsetMm:14};
 const normalHeightPt=24.787050247192383,heightPt=20.54;
 segment.firstDisplayBox={firstId:"title",nextId:"subtitle",firstSha256:firstDisplayNodeSha256(children[0]),nextSha256:firstDisplayNodeSha256(children[1]),geometrySha256:firstDisplayGeometrySha256(design,segment),normalHeightPt,heightPt,
   baseTopInsetMm:14,compensatedTopInsetMm:14+(normalHeightPt-heightPt)/2*25.4/72,
   sourceFirstBaselinePt:57.40802001953125,sourceNextBaselinePt:71.35601806640625};
 return {design:{...design,flowPlan:[segment]},children};
}
