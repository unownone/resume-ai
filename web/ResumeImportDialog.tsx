import { captureAnalyticsEvent } from "./analytics.ts";
import {reviewTexNativeAdoptedAdvances} from "./tex-native-adopted-advance-review.ts";
import {reviewPdfNativeAdvances} from "./pdf-native-advance-review.ts";
import {canonicalWideResource,measurePinnedVersionedWords,measurePinnedHistoricalWords} from "./measure-pinned-historical-words.ts";
import {applyExplicitHistoricalMixedRows} from "./pdf-mixed-historical-review.ts";
import {measurePinnedTexOutline} from "./measure-pinned-tex-outline.ts";
import {applyThirdLeadBaselines} from "./third-lead-baseline.ts";
import {refineFirstDisplayBox} from "./first-display-measurement.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import {proposePdfHistoricalSourceRows,applyReviewedHistoricalProposals,applyExplicitTexHistoricalVersion} from "./historical-font-review.ts";
import {proposePdfJoinedBlanks,applyPdfJoinedBlanks,validateMeasuredPdfJoinedBlanks,type PdfJoinedBlankProposal} from "./pdf-joined-blank-review.ts";
import {sharesInlineHeadingBaseline} from "./inline-heading-metrics.ts";
import {collectTexMarkerMeasurements} from "./measure-tex-marker.ts";
import {proposeTexItemizeGeometry,measureTexItemizeGeometry,type TexItemizeMeasuredProposal} from "./tex-itemize-review.ts";
import {applyTexMeasuredItemize} from "./tex-measured-spacing.ts";
import {proposePdfExplicitSpaces,provePdfSourceSpaces,proveCompletePdfWordWidths,applyPdfExplicitSpaces,validateMeasuredPdfExplicitSpaces,type PdfExplicitSpaceProposal} from "./pdf-explicit-space-review.ts";
import {validateEditableFlowPlan,type EditableFlowPlan,type NativeDisplayBaselines,type NativeAdvanceWitnesses,type NativeMixedBaselines,type NativePitchWitness,type NativeAuthoredRegions,type NativePdfAdjacentWitness,type NativeStyledBlankWitness} from "../packages/domain/flow-layout.ts";
import {proposePdfPlainUnderlines,applyPdfPlainUnderlines} from "./pdf-plain-underline-review.ts";
import {proposeNativeAuthoredRegions,proposeTexNativeDisplayBaselines,proposeTexCompactLeading,proposeTexInlineLeading,validateTexInlineLeading,proposeTexMeasuredDividers,proposeTexMeasuredGaps,proposeTexMeasuredTopInsets,proposeTexColumnEntrance,proposeTexFirstDisplayBox,proposeTexThirdLeadBaseline,applyTexMeasuredGeometry,type TexMeasuredInput,type TexMeasuredPitch,type TexMeasuredGap,type TexMeasuredDivider} from "./tex-measured-spacing.ts";
import {proposeTexEditableFlow,texFlowConsentKey} from "./tex-flow-review.ts";
import {proposeTexInlineHeadings,applyTexInlineHeadings} from "./tex-inline-heading-review.ts";
import {proposePdfTrailingDetails,attachPdfTrailingDetail,detachPdfTrailingDetail,proposePdfTrailingDetailTypography,applyPdfTrailingDetailTypography,type TrailingDetailPair} from "./pdf-trailing-detail-review.ts";
import {proposePdfSourceTracking,applyPdfSourceTracking,type SourceTrackingProposal} from "./pdf-source-tracking-review.ts";
import {proposePdfRunSizes,applyPdfRunSizes} from "./pdf-run-size-review.ts";
import {proposePdfRegionPanels,proposePdfPanelInsets,proposePdfPanelVerticalGeometry,applyPdfPanelVerticalGeometry,type PanelVerticalGeometry} from "./pdf-region-panel-review.ts";
import {proposeNativeStyledBlanks,proposeNativePdfAdjacent,proposeNativeMixedBaselines,proposeNativePitchWitness,proposeNativeSourceDisplayBaselines,proposeRegionPitches,proposeRegionLead,proposeRegionGaps,applyRegionSpacing,proposeRegionTopInsets,applyRegionTopInsets,proposeRegionFirstDisplayBoxes,proposeRegionThirdLeadBaselines,applyRegionFirstDisplayBoxes,type RegionPitch,type RegionGap,type RegionTop} from "./pdf-region-spacing.ts";
import {proposePdfJustification,applyPdfJustification} from "./pdf-word-spacing-review.ts";
import {proposePdfMarkerGeometry,applyPdfMarkerGeometry} from "./pdf-marker-review.ts";
import {classifyPdfSourceRegions} from "./pdf-region-review.ts";
import {proposeCompactSourceLeading,applyCompactSourceLeading,validateCompactSourceLeading,type CompactLeading} from "./pdf-compact-leading-review.ts";
import {proposePdfRegionGroups,applyPdfRegionGroup,proposePdfEditableFlow,type PdfRegionGroup} from "./pdf-region-review.ts";
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from "./tex-typography-review.ts";
import {proposePdfDividers,measurePdfDividers,applyPdfDividers,type MeasuredDivider} from "./pdf-divider-review.ts";
import {proposePdfSideInsets} from "./pdf-side-insets-review.ts";
import {proposePdfSpacing,applyPdfSpacing,type GapProposal,type TopProposal} from "./pdf-spacing-review.ts";
import {applyPdfLinePitch,proposePdfLinePitch} from "./pdf-line-pitch-review.ts";
import {proposePdfDateTypography} from "./pdf-date-typography-review.ts";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Button, Field, FieldLabel, Input, Checkbox, FieldDescription, Spinner, NativeSelect,NativeSelectOption, Collapsible,CollapsibleTrigger,CollapsibleContent } from "@unownone/destiny";

import { ImportReviewSection, TexIssueGroups, groupTexIssues } from "./ImportReviewSections.tsx";
import { TransferDialog, TransferFileTile, TransferFinding, TransferPaper,TransferSteps,TransferSummary } from "./TransferUI.tsx";
import { edgeMarginMm } from "../packages/domain/page-design.ts";
import type { ResumeDraft, ResumeDesign, ResumeNode } from "../packages/domain/types.ts";
import { stageImport,importEvidence } from "../server/import-evidence.ts";
import type { ImportEvidence, ImportWarning } from "../server/import-evidence.ts";
import { isResumeFont } from "../packages/fonts/catalog.ts";
import type { TexProjectIssue } from "../packages/latex/project-import.ts";
import { childrenSchema } from "../server/resume-contract.ts";
import { z } from "zod";
import { proposePdfGeometry, proposePdfLeftInset } from "./pdf-import-evidence.ts";
import { applyPdfFonts, proposePdfFonts, type PdfFontEvidence } from "./pdf-font-review.ts";
import { proposePdfRoleDates, attachPdfRoleDate, detachPdfRoleDate, type DatePair } from "./pdf-role-date-review.ts";
import { proposePdfContinuations, attachPdfContinuation, detachPdfContinuation, continuationSourceIds, type ContinuationPair } from "./pdf-continuation-review.ts";
import { proposePdfRunEmphasis,applyPdfRunEmphasis } from "./pdf-run-emphasis.ts";
import { proposePdfRunColors,applyPdfRunColors } from "./pdf-run-color-review.ts";
import {proposePdfNoLinkUnderline} from "./pdf-link-decoration-review.ts";
import { proposePdfLinkAccent } from "./pdf-source-link-color.ts";
import { proposePdfColors,applyPdfColors,pdfFontSuggestion } from "./pdf-visual-review.ts";
import { proposePdfGroups,applyPdfGroup } from "./pdf-group-review.ts";
import { uniformPdfPaper } from "./import-paper.ts";
import { correctImport,importCounts,reviewFinding,importWarningKey,ImportOutcomeUnknown,pdfSourceNotice } from "./import-review.ts";
import type { ReviewCorrection } from "./import-review.ts";
import { applyAllPdfStructureProposals,applyAllPdfRegionGroups,applyAllPdfGroups,applyAllPdfRoleDates,applyAllPdfTrailingDetails,applyAllPdfContinuations } from "./import-review-batch.ts";
import { autoStructurePdfImport, type AutoStructuredPdfResult } from "./pdf-auto-structure.ts";
import Preview,{captureParagraphMetrics,captureRegionParagraphMetrics,type RegionParagraphMetric} from "./Preview.tsx";

type Candidate = { evidence:Evidence;provenance:ReturnType<typeof match>["provenance"];children:ResumeNode[]; design:Partial<ResumeDesign>; warnings:ImportWarning[]; detail:string; paperBasis?:"tex-declared"|"pdf-measured" };
type Evidence=ImportEvidence;
type ImportInput=Pick<ResumeDraft,"name"|"children"|"design"|"folderId">;
const schema=z.strictObject(importEvidence);
const stagedChildren=childrenSchema(z.strictObject({}));
const stages=["Choose file","Read","Match","Review"] as const;
const ReviewPreview=memo(Preview);
const kinds=["header","contact","heading","experience-heading","employer","role","paragraph","bullet"] as const;
function sourceLabel(issue:TexProjectIssue){return issue.file+":"+issue.line+": "+issue.message;}
function match(input:Evidence) {
  const result=stageImport(schema.parse(input));
  return {...result,children:stagedChildren.parse(result.children)};
}
export function ResumeImportDialog({folderId,folderName,design,close,apply,dark,scheme,replacement,replacementUnavailable=false,guest=false,initialFile=null}:{
  folderId:string;folderName:string;design:Partial<ResumeDesign>;close:()=>void;
  apply:(input:ImportInput,replace?:ResumeDraft)=>Promise<void>;dark:boolean;scheme:string;
  replacement?:ResumeDraft|null;replacementUnavailable?:boolean;guest?:boolean;
  /** Dashboard-selected file remains local until explicit Read and review. */
  initialFile?:File|null;
}){
  const active=useRef<AbortController|null>(null);
  const committing=useRef(false);
  const fileInputRef=useRef<HTMLInputElement>(null);
  const [file,setFile]=useState<File|null>(()=>initialFile),[candidate,setCandidate]=useState<Candidate|null>(null);
  const [autoApplyPhase,setAutoApplyPhase]=useState<"idle"|"presentation"|"measure-pass-1"|"measure-pass-2">("idle");
  const applyingAll=autoApplyPhase!=="idle";
  useEffect(()=>{
    const input=fileInputRef.current;
    if(!input)return;
    if(!file){input.value="";return;}
    if(input.files?.[0]===file)return;
    try{
      const dt=new DataTransfer();
      dt.items.add(file);
      input.files=dt.files;
    }catch{
      // Some restricted browser contexts disallow programmatic DataTransfer assignment.
    }
  },[file]);
  const [name,setName]=useState(()=>initialFile?.name.replace(/\.(pdf|tex|zip|json)$/iu,"").slice(0,150)||""),[stage,setStage]=useState(0),[error,setError]=useState(""),[accept,setAccept]=useState(false);
  const [busy,setBusy]=useState(false);
  const [outcomeUnknown,setOutcomeUnknown]=useState(false);
  const [previewVisible,setPreviewVisible]=useState(()=>!matchMedia("(max-width: 43rem)").matches);
  const [reviewEvidence,setReviewEvidence]=useState<Evidence|null>(null);
  const [originalEvidence,setOriginalEvidence]=useState<Evidence|null>(null);
  const [originalWarnings,setOriginalWarnings]=useState<ImportWarning[]>([]);
  const [reviewFont,setReviewFont]=useState(design.font||"Inter");
  const [linkInputs,setLinkInputs]=useState<Record<string,string>>({});
  const [replace,setReplace]=useState(false),[confirmReplace,setConfirmReplace]=useState(false);
  const [issues,setIssues]=useState<TexProjectIssue[]>([]);
  const [additional,setAdditional]=useState<Map<string,Uint8Array>>(()=>new Map());
  const [assetPath,setAssetPath]=useState("");
  const [entries,setEntries]=useState<string[]>([]),[entry,setEntry]=useState("");
  const [preservePaper,setPreservePaper]=useState(false);
  const paperProposal=useRef<string|undefined>(undefined);
  const [texSource,setTexSource]=useState<TexTypographySource|null>(null);
  const [acceptedTexType,setAcceptedTexType]=useState("");
  const [acceptedTexMargins,setAcceptedTexMargins]=useState("");
  const [acceptedTexDate,setAcceptedTexDate]=useState("");
  const [acceptedTexGaps,setAcceptedTexGaps]=useState("");
  const [texHistoricalChoice,setTexHistoricalChoice]=useState("");
  const [acceptedHistorical,setAcceptedHistorical]=useState("");
  const [explicitHistorical,setExplicitHistorical]=useState<{key:string;family:string}|null>(null);
  const clearTexReview=()=>{setTexHistoricalChoice("");setAcceptedTexType("");setAcceptedTexMargins("");setAcceptedTexDate("");setAcceptedTexGaps("");};
  const [pdfSource,setPdfSource]=useState<PdfFontEvidence|null>(null);
  const [preserveSizes,setPreserveSizes]=useState(false),[preserveFonts,setPreserveFonts]=useState(false),[preserveColors,setPreserveColors]=useState(false),[preserveEmphasis,setPreserveEmphasis]=useState(false);
  const [datePairs,setDatePairs]=useState<DatePair[]>([]);
  const [detailPairs,setDetailPairs]=useState<TrailingDetailPair[]>([]);
  const [acceptedDateFace,setAcceptedDateFace]=useState("");
  const [acceptedSides,setAcceptedSides]=useState("");
  const [acceptedPitch,setAcceptedPitch]=useState("");
  const [continuations,setContinuations]=useState<ContinuationPair[]>([]);
  const [preserveInset,setPreserveInset]=useState(false),[adjustInset,setAdjustInset]=useState<string|null>(null);
  const [autoPdf,setAutoPdf]=useState<AutoStructuredPdfResult|null>(null);
  const clearPdfReview=()=>{setAutoPdf(null);setAcceptedHistorical("");setExplicitHistorical(null);setAcceptedSides("");setAcceptedPitch("");setAcceptedDateFace("");setDatePairs([]);setDetailPairs([]);setContinuations([]);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);};
  const [restaged,setRestaged]=useState(false);
  const [paperWarning,setPaperWarning]=useState<string|undefined>(undefined);
  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{if(error&&autoApplyPhase!=="idle")setAutoApplyPhase("idle");},[error,autoApplyPhase]);
  function reset(next:File|null){
    if(outcomeUnknown)return;
    active.current?.abort();setAutoApplyPhase("idle");setBusy(false);setFile(next);setCandidate(null);setError("");setAccept(false);setStage(0);setReviewEvidence(null);setReviewFont(design.font||"Inter");setOriginalEvidence(null);setOriginalWarnings([]);setLinkInputs({});setConfirmReplace(false);setReplace(false);
    setEntries([]);setEntry("");setIssues([]);setAdditional(new Map());setAssetPath("");setPreservePaper(false);paperProposal.current=undefined;setRestaged(false);setPaperWarning(undefined);setPdfSource(null);setTexSource(null);clearTexReview();clearPdfReview();
    setName(next?.name.replace(/\.(pdf|tex|zip|json)$/iu,"").slice(0,150)||"");
  }
  // A dependency change can change the meaning or order of every parsed row.
  // Preserve the user's destination, name and reviewed font/paper choices; do
  // not replay positional row/link corrections against a different document.
  function invalidateReview(){
    clearTexReview();setTexSource(null);setRestaged(!!reviewEvidence);setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");setCandidate(null);setStage(1);
  }
  async function addAsset(selected:File|null){
    if(!selected||!assetPath||busy||outcomeUnknown)return;
    const path=assetPath;
    active.current?.abort();const controller=new AbortController();active.current=controller;setBusy(true);
    try{
      if(additional.has(path))throw Error("This path is already supplied. Remove it before choosing another file.");
      if(selected.size>24*1024*1024||[...additional.values()].reduce((n,v)=>n+v.byteLength,0)+selected.size>24*1024*1024)throw Error("Additional assets exceed the project size limit.");
      const bytes=new Uint8Array(await selected.arrayBuffer());controller.signal.throwIfAborted();
      setAdditional(previous=>{
        if(previous.has(path))return previous;
        return new Map(previous).set(path,bytes);
      });
      setAssetPath(issues.find(issue=>issue.path&&issue.path!==path&&issue.kind!=="unsupported"&&!additional.has(issue.path))?.path??"");
      invalidateReview();
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Unable to add asset.");}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  async function read(){
    if(!file||busy||outcomeUnknown)return;active.current?.abort();const controller=new AbortController();active.current=controller;
    const format=/\.pdf$/iu.test(file.name)?"pdf":/\.zip$/iu.test(file.name)?"zip":/\.tex$/iu.test(file.name)?"tex":"json";
    captureAnalyticsEvent("import_started",{format});
    setBusy(true);setError("");setStage(1);setCandidate(null);setAccept(false);setConfirmReplace(false);setPdfSource(null);setTexSource(null);clearTexReview();clearPdfReview();
    const signal=controller.signal;
    try{
      let input:unknown,detail="Extracted evidence JSON",nextDesign={...design},paperBasis:Candidate["paperBasis"],extractedPdf:PdfFontEvidence|null=null;
      if(/\.pdf$/iu.test(file.name)){
        const {extractBrowserPdfEvidence}=await import("./pdf-import.ts");
        const pdf=await extractBrowserPdfEvidence(file,{signal});
        signal.throwIfAborted();
        extractedPdf=pdf;
        setPdfSource(pdf);detail=pdf.pages.length+" PDF source pages";input=pdf.evidence;
        const paper=uniformPdfPaper(pdf.pages);if(paper){nextDesign={...nextDesign,paper};paperBasis="pdf-measured";}
      }else if(/\.(tex|zip)$/iu.test(file.name)){
        const {prepareTexImport}=await import("./tex-import-evidence.ts");
        const result=await prepareTexImport(file,{entry:entry||undefined,additionalFiles:additional,signal});
        signal.throwIfAborted();setEntries(result.entries);setIssues(result.issues);setPaperWarning(result.paperWarning);
        if(result.entry&&!entry)setEntry(result.entry);
        const required=result.issues.filter(issue=>issue.path&&issue.kind!=="unsupported"&&!additional.has(issue.path));
        setAssetPath(path=>required.some(issue=>issue.path===path)?path:required[0]?.path??"");
        if(!result.evidence)throw Error(result.entries.length>1&&!entry?"Choose the main TeX document and retry.":"Required TeX source content could not be recovered.");
        input=result.evidence;detail="Editable TeX source";
        if(result.sourceTypography)setTexSource({evidence:schema.parse(result.evidence),sourceTypography:result.sourceTypography,sourceFlow:result.sourceFlow,
          sourceDesign:result.sourceDesign,declaredPaper:result.declaredPaper});
        if(result.declaredPaper){nextDesign={...nextDesign,paper:result.declaredPaper};paperBasis="tex-declared";}
      }else if(/\.json$/iu.test(file.name)){
        if(file.size>500000)throw Error("Evidence file is too large.");
        const json=JSON.parse(await file.text());input=json?.evidence??json;
      }else throw Error("Choose a PDF, TeX, ZIP or extracted evidence JSON file.");
      signal.throwIfAborted();setStage(2);
      // Yield once so the matching state is observable and cancel remains meaningful.
      await new Promise<void>(resolve=>setTimeout(resolve,0));signal.throwIfAborted();
      const parsed=schema.parse(input);const result=match(parsed);signal.throwIfAborted();
      // Exact identical source evidence means the prior correction identities
      // are still valid (e.g. a newly supplied cosmetic asset changes no rows).
      const unchanged=originalEvidence&&JSON.stringify(originalEvidence)===JSON.stringify(parsed);
      const reviewed=unchanged&&reviewEvidence&&!/\.pdf$/iu.test(file.name)?reviewEvidence:parsed;
      const reviewedResult=reviewed===parsed?result:match(reviewed);
      setReviewEvidence(reviewed);setOriginalEvidence(parsed);setOriginalWarnings(result.warnings);
      if(!unchanged)setLinkInputs({});
      if(unchanged)setRestaged(false);
      const paper=paperBasis?nextDesign.paper:undefined;
      if(paper!==paperProposal.current)setPreservePaper(false);
      paperProposal.current=paper;
      if(extractedPdf){
        const autoResult=autoStructurePdfImport(extractedPdf,nextDesign);
        const s=autoResult.summary;
        const shouldAuto=s.applied&&(Boolean(s.bodyFont)||s.sections>=2||s.keyValues>0||s.continuations>0||s.bullets>0);
        if(shouldAuto){
          setAutoPdf(autoResult);
          if(autoResult.design.font)setReviewFont(autoResult.design.font);
          if(autoResult.design.paper)setPreservePaper(true);
        }
      }
      setCandidate({evidence:reviewed,provenance:reviewedResult.provenance,children:reviewedResult.children,design:nextDesign,warnings:reviewedResult.warnings,detail,paperBasis});setStage(3);
    }catch(e){if(!signal.aborted){captureAnalyticsEvent("import_failed",{reason:"read"});setError(e instanceof Error?e.message:"Unable to read this file.");}}
    finally{if(!signal.aborted)setBusy(false);}
  }
  function correct(correction:ReviewCorrection){
    if(!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    if(rowLocked(correction.sourceId)){setError("Restore the joined or attached source row before editing its grouping.");return;}
    try{
      const next=correctImport(reviewEvidence,correction);
      const result=match(next);
      setAutoPdf(null);clearTexReview();setReviewEvidence(next);setCandidate({...candidate,evidence:next,provenance:result.provenance,children:result.children,warnings:result.warnings});
      setAccept(false);setConfirmReplace(false);setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not correct this row.");}
  }
  function revert(){
    if(!originalEvidence||!candidate||outcomeUnknown)return;
    const result=match(originalEvidence);
    setAutoApplyPhase("idle");clearTexReview();clearPdfReview();setReviewEvidence(originalEvidence);setCandidate({...candidate,evidence:originalEvidence,provenance:result.provenance,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setLinkInputs({});setError("");
  }
  function reviewDatePair(pair:DatePair,restore=false){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    try{
      const next=restore?detachPdfRoleDate(pdfSource,reviewEvidence,pair):attachPdfRoleDate(pdfSource,reviewEvidence,pair);
      const result=match(next);
      setAutoPdf(null);setReviewEvidence(next);setCandidate({...candidate,evidence:next,provenance:result.provenance,children:result.children,warnings:result.warnings});
      setDatePairs(previous=>restore?previous.filter(p=>p.roleSourceId!==pair.roleSourceId):[...previous,pair]);
      setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not review source date.");}
  }
  function reviewDetailPair(pair:TrailingDetailPair,restore=false){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    try{
      const next=restore?detachPdfTrailingDetail(pdfSource,reviewEvidence,pair):attachPdfTrailingDetail(pdfSource,reviewEvidence,pair);
      const result=match(next);
      setAutoPdf(null);setReviewEvidence(next);setCandidate({...candidate,evidence:next,provenance:result.provenance,children:result.children,warnings:result.warnings});
      setDetailPairs(previous=>restore?previous.filter(p=>p.labelSourceId!==pair.labelSourceId):[...previous,pair]);
      setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not review the source right-side detail.");}
  }
  function reviewContinuation(pair:ContinuationPair,restore=false){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    try{
      const next=restore?detachPdfContinuation(pdfSource,reviewEvidence,pair):attachPdfContinuation(pdfSource,reviewEvidence,pair);
      const result=match(next);
      setAutoPdf(null);setReviewEvidence(next);setCandidate({...candidate,evidence:next,provenance:result.provenance,children:result.children,warnings:result.warnings});
      setContinuations(previous=>restore?previous.filter(p=>p.firstSourceId!==pair.firstSourceId):[...previous,pair]);
      setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
    }catch(e){setError(e instanceof Error?e.message:"Could not review source continuation.");}
  }
  function reviewGroup(proposal:ReturnType<typeof proposePdfGroups>[number]){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    try{
      const next=applyPdfGroup(pdfSource,reviewEvidence,proposal),result=match(next);
      setAutoPdf(null);setReviewEvidence(next);setCandidate({...candidate,evidence:next,provenance:result.provenance,children:result.children,warnings:result.warnings});
      setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);
    }catch(e){setError(e instanceof Error?e.message:"Could not review source grouping.");}
  }
  function reviewRegionGroup(proposal:PdfRegionGroup){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown)return;
    try{const next=applyPdfRegionGroup(pdfSource,reviewEvidence,proposal),result=match(next);
      setAutoPdf(null);setReviewEvidence(next);setCandidate({...candidate,evidence:next,provenance:result.provenance,children:result.children,warnings:result.warnings});setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);
    }catch(e){setError(e instanceof Error?e.message:"Source region grouping could not be reviewed.");}
  }
  function reviewAllRegionGroups(){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown||applyingAll)return;
    const batch=applyAllPdfRegionGroups(pdfSource,reviewEvidence);if(!batch.applied)return;
    const result=match(batch.review);
    setAutoPdf(null);setReviewEvidence(batch.review);setCandidate({...candidate,evidence:batch.review,provenance:result.provenance,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
  }
  function reviewAllGroups(){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown||applyingAll)return;
    const batch=applyAllPdfGroups(pdfSource,reviewEvidence);if(!batch.applied)return;
    const result=match(batch.review);
    setAutoPdf(null);setReviewEvidence(batch.review);setCandidate({...candidate,evidence:batch.review,provenance:result.provenance,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
  }
  function reviewAllDates(){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown||applyingAll)return;
    const batch=applyAllPdfRoleDates(pdfSource,reviewEvidence,datePairs);if(!batch.applied)return;
    const result=match(batch.review);
    setAutoPdf(null);setReviewEvidence(batch.review);setDatePairs(batch.datePairs);setCandidate({...candidate,evidence:batch.review,provenance:result.provenance,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
  }
  function reviewAllDetails(){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown||applyingAll)return;
    const batch=applyAllPdfTrailingDetails(pdfSource,reviewEvidence,detailPairs);if(!batch.applied)return;
    const result=match(batch.review);
    setAutoPdf(null);setReviewEvidence(batch.review);setDetailPairs(batch.detailPairs);setCandidate({...candidate,evidence:batch.review,provenance:result.provenance,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
  }
  function reviewAllContinuations(){
    if(!pdfSource||!reviewEvidence||!candidate||busy||outcomeUnknown||applyingAll)return;
    const batch=applyAllPdfContinuations(pdfSource,reviewEvidence,continuations);if(!batch.applied)return;
    const result=match(batch.review);
    setAutoPdf(null);setReviewEvidence(batch.review);setContinuations(batch.continuations);setCandidate({...candidate,evidence:batch.review,provenance:result.provenance,children:result.children,warnings:result.warnings});
    setAccept(false);setConfirmReplace(false);setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);setError("");
  }
  function applyAllDetected(){
    if(!candidate||busy||outcomeUnknown||applyingAll)return;
    setError("");setAccept(false);setConfirmReplace(false);
    if(pdfSource&&reviewEvidence){
      const batch=applyAllPdfStructureProposals(pdfSource,reviewEvidence,{datePairs,detailPairs,continuations});
      if(batch.counts.total>0){
        const result=match(batch.review);
        setAutoPdf(null);setReviewEvidence(batch.review);setDatePairs(batch.datePairs);setDetailPairs(batch.detailPairs);setContinuations(batch.continuations);
        setCandidate({...candidate,evidence:batch.review,provenance:result.provenance,children:result.children,warnings:result.warnings});
        setPreserveSizes(false);setPreserveFonts(false);setPreserveColors(false);setPreserveEmphasis(false);setPreserveInset(false);setAdjustInset(null);
      }
      setAutoApplyPhase("presentation");
      return;
    }
    if(texSource&&texProposal){
      setAutoApplyPhase("presentation");
    }
  }
  const groupingProposals=useMemo(()=>pdfSource&&reviewEvidence?proposePdfGroups(pdfSource,reviewEvidence):[],[pdfSource,reviewEvidence]);
  const regionGrouping=useMemo(()=>pdfSource&&reviewEvidence?proposePdfRegionGroups(pdfSource,reviewEvidence):[],[pdfSource,reviewEvidence]);
  const rowLocked=(id:string)=>datePairs.some(p=>p.roleSourceId===id)||detailPairs.some(p=>p.labelSourceId===id)||continuations.some(p=>p.firstSourceId===id);
  const continuationProposals=useMemo(()=>pdfSource&&reviewEvidence?proposePdfContinuations(pdfSource,reviewEvidence):[],[pdfSource,reviewEvidence]);
  const sourceRowText=(id:string)=>originalEvidence?.rows.find(row=>row.sourceId===id)?.runs.map(run=>run.text).join("")??"";
  const detailProposals=useMemo(()=>pdfSource&&reviewEvidence?proposePdfTrailingDetails(pdfSource,reviewEvidence):[],[pdfSource,reviewEvidence]);
  const dateProposals=useMemo(()=>pdfSource&&reviewEvidence?proposePdfRoleDates(pdfSource,reviewEvidence):[],[pdfSource,reviewEvidence]);
  // Recompute provenance after every correction: block IDs can change when rows move.
  // Reuse the exact staged evidence/provenance pair; only restage if a
  // transient state update exposes a different evidence object.
  const reviewProvenance=useMemo(()=>candidate&&candidate.evidence===reviewEvidence?candidate.provenance:reviewEvidence?match(reviewEvidence).provenance:[],[candidate,reviewEvidence]);
  const runSizeProposals=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfRunSizes(pdfSource,reviewEvidence,reviewProvenance,candidate.children):[],[pdfSource,reviewEvidence,reviewProvenance,candidate]);
  const runSizeKey=useMemo(()=>runSizeProposals.length?JSON.stringify([reviewEvidence,reviewProvenance,runSizeProposals]):"",[reviewEvidence,reviewProvenance,runSizeProposals]);
  const [acceptedRunSize,setAcceptedRunSize]=useState("");
  useEffect(()=>setAcceptedRunSize(""),[runSizeKey,pdfSource]);
  const acceptedRunSizes=useMemo(()=>runSizeKey&&acceptedRunSize===runSizeKey?runSizeProposals:[],[runSizeKey,acceptedRunSize,runSizeProposals]);
  const independentRunSizeIds=useMemo(()=>new Set(acceptedRunSizes.map(p=>p.blockId)),[acceptedRunSizes]);
  const rawMeasured=useMemo(()=>pdfSource&&reviewEvidence ? proposePdfGeometry(pdfSource,reviewProvenance).typography : [],[pdfSource,reviewEvidence,reviewProvenance]);
  const measuredMap=useMemo(()=>new Map(rawMeasured.map(item=>[item.blockId,item])),[rawMeasured]);
  const measured=useMemo(()=>{
    const safeSizeIds=new Set<string>();
    function collectSafeSizes(nodes:ResumeNode[]):boolean {
      return nodes.reduce((all,node)=>{
        const covered=collectSafeSizes(node.children??[]);
        const inherits=node.type==="section"||node.type==="header";
        const own=!node.text.trim()||measuredMap.has(node.id)||independentRunSizeIds.has(node.id);
        if(own&&(!inherits||covered))safeSizeIds.add(node.id);
        return all&&own&&covered;
      },true);
    }
    if(candidate)collectSafeSizes(candidate.children);
    return rawMeasured.filter(item=>safeSizeIds.has(item.blockId));
  },[candidate,rawMeasured,measuredMap,independentRunSizeIds]);
  const sizes=useMemo(()=>new Map(measured.map(item=>[item.blockId,item.sizePt])),[measured]);
  const fontProposals=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfFonts(pdfSource,reviewEvidence,reviewProvenance,candidate.children,continuations,datePairs,preserveEmphasis,detailPairs):[],[pdfSource,reviewEvidence,reviewProvenance,candidate,continuations,datePairs,preserveEmphasis,detailPairs]);
  const historicalProposals=useMemo(()=>pdfSource&&candidate?proposePdfHistoricalSourceRows(pdfSource,fontProposals,continuations,candidate.children):[],[pdfSource,candidate,fontProposals,continuations]);
  const historicalOptions=useMemo(()=>Object.entries(historicalPortableFamilies).filter(([,family])=>fontProposals.some(p=>p.face.font===family.fontFamily)).map(([key])=>key),[fontProposals]);
  const historicalKey=useMemo(()=>historicalOptions.length?JSON.stringify([reviewEvidence,reviewProvenance,fontProposals,historicalProposals,pdfSource?.visualEvidence?.rowFontResources,pdfSource?.visualEvidence?.fontResources]):"",[reviewEvidence,reviewProvenance,fontProposals,historicalProposals,historicalOptions,pdfSource]);
  const explicitHistoricalFamily=preserveFonts&&historicalKey&&explicitHistorical?.key===historicalKey&&historicalOptions.includes(explicitHistorical.family)?explicitHistorical.family:undefined;
  const reviewedFontProposals=useMemo(()=>applyReviewedHistoricalProposals(fontProposals,historicalProposals,!!historicalKey&&acceptedHistorical===historicalKey,explicitHistoricalFamily),[fontProposals,historicalProposals,historicalKey,acceptedHistorical,explicitHistoricalFamily]);
  const uniformSized=useMemo(()=>{
    const applySizes=(nodes:ResumeNode[]):ResumeNode[]=>nodes.map(node=>({
      ...node,...(sizes.has(node.id)?{typography:{...node.typography,size:sizes.get(node.id)!}}:{}),
      ...(node.children?{children:applySizes(node.children)}:{}),
    }));
    return candidate&&(preserveSizes?applySizes(candidate.children):candidate.children);
  },[candidate,preserveSizes,sizes]);
  const sized=useMemo(()=>uniformSized&&(acceptedRunSizes.length?applyPdfRunSizes(uniformSized,acceptedRunSizes):uniformSized),[uniformSized,acceptedRunSizes]);
  const styledChildren=useMemo(()=>sized&&(preserveFonts?applyPdfFonts(sized,reviewedFontProposals):sized),[sized,preserveFonts,reviewedFontProposals]);
  const observedInset=useMemo(()=>pdfSource ? proposePdfLeftInset(pdfSource) : undefined,[pdfSource]);
  const chosenInset=adjustInset===null ? observedInset : adjustInset.trim()==="" ? undefined : Number(adjustInset);
  const insetValid=chosenInset!==undefined&&Number.isFinite(chosenInset)&&chosenInset>=edgeMarginMm.min&&chosenInset<=edgeMarginMm.max;
  const baseDateFace=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfDateTypography(pdfSource,reviewEvidence,datePairs,reviewProvenance,candidate.children):undefined,[pdfSource,reviewEvidence,candidate,datePairs,reviewProvenance]);
  const dateFace=useMemo(()=>baseDateFace&&explicitHistoricalFamily&&historicalPortableFamilies[explicitHistoricalFamily]?.fontFamily===baseDateFace.font?
    {...baseDateFace,font:explicitHistoricalFamily}:baseDateFace,[baseDateFace,explicitHistoricalFamily]);
  const dateFaceKey=useMemo(()=>dateFace?JSON.stringify([reviewEvidence,datePairs,dateFace]):"",[reviewEvidence,datePairs,dateFace]);
  useEffect(()=>setAcceptedDateFace(""),[dateFaceKey]);
  const selectedPaper=candidate&&(preservePaper?candidate.design.paper:design.paper);
  const baseTexProposal=useMemo(()=>texSource&&reviewEvidence&&candidate?proposeTexTypography(texSource,reviewEvidence,reviewProvenance,candidate.children,selectedPaper||undefined):undefined,[texSource,reviewEvidence,reviewProvenance,candidate,selectedPaper]);
  const texHistoricalOptions=useMemo(()=>baseTexProposal?Object.entries(historicalPortableFamilies).filter(([,family])=>baseTexProposal.design.font===family.fontFamily||baseTexProposal.rows.some(r=>r.typography.font===family.fontFamily)||baseTexProposal.date?.font===family.fontFamily).map(([key])=>key):[],[baseTexProposal]);
  const texProposal=useMemo(()=>baseTexProposal&&texHistoricalOptions.includes(texHistoricalChoice)?applyExplicitTexHistoricalVersion(baseTexProposal,texHistoricalChoice):baseTexProposal,[baseTexProposal,texHistoricalOptions,texHistoricalChoice]);
  const texKey=useMemo(()=>texProposal?JSON.stringify([reviewEvidence,texProposal,selectedPaper,reviewFont]):"",[reviewEvidence,texProposal,selectedPaper,reviewFont]);
  const useTexType=!!texKey&&acceptedTexType===texKey;
  const approvedTexHistoricalAlias=useTexType&&texHistoricalOptions.includes(texHistoricalChoice)?texHistoricalChoice:undefined;
  const useTexMargins=!!texKey&&acceptedTexMargins===texKey;
  const useTexDate=!!texKey&&acceptedTexDate===texKey;
  const [acceptedTexLinks,setAcceptedTexLinks]=useState("");
  useEffect(()=>setAcceptedTexLinks(""),[texKey]);
  const useTexLinks=!!texKey&&acceptedTexLinks===texKey;
  const useTexGaps=useTexType&&acceptedTexGaps===texKey;
  const sides=useMemo(()=>pdfSource&&reviewEvidence?proposePdfSideInsets(pdfSource,reviewEvidence,datePairs,selectedPaper||undefined):undefined,[pdfSource,reviewEvidence,datePairs,selectedPaper]);
  const sidesKey=useMemo(()=>sides?JSON.stringify([reviewEvidence,datePairs,selectedPaper,sides]):"",[reviewEvidence,datePairs,selectedPaper,sides]);
  useEffect(()=>setAcceptedSides(""),[sidesKey]);
  const linkAccent=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfLinkAccent(pdfSource,reviewEvidence,candidate.children):undefined,[pdfSource,reviewEvidence,candidate]);
  const linkAccentKey=useMemo(()=>linkAccent?JSON.stringify([reviewEvidence,linkAccent]):"",[reviewEvidence,linkAccent]);
  const [acceptedLinkAccent,setAcceptedLinkAccent]=useState("");
  useEffect(()=>setAcceptedLinkAccent(""),[linkAccentKey]);
  const regionPlan=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfEditableFlow(pdfSource,reviewEvidence,reviewProvenance,candidate.children,{dates:datePairs,continuations,details:detailPairs}):undefined,[pdfSource,reviewEvidence,reviewProvenance,candidate,datePairs,continuations,detailPairs]);
  const regionKey=useMemo(()=>regionPlan?JSON.stringify([reviewEvidence,regionPlan,selectedPaper]):"",[reviewEvidence,regionPlan,selectedPaper]);
  const [acceptedRegion,setAcceptedRegion]=useState("");
  useEffect(()=>setAcceptedRegion(""),[regionKey]);
  const sourcePanels=useMemo(()=>pdfSource&&reviewEvidence&&candidate&&regionPlan&&acceptedRegion===regionKey?proposePdfRegionPanels(pdfSource,reviewEvidence,reviewProvenance,candidate.children,regionPlan,{dates:datePairs,continuations,details:detailPairs}).filter(p=>p.side==="left"):[],[pdfSource,reviewEvidence,candidate,reviewProvenance,regionPlan,acceptedRegion,regionKey,datePairs,continuations,detailPairs]);
  const panelInsets=useMemo(()=>pdfSource&&proposePdfPanelInsets(pdfSource,sourcePanels,selectedPaper||undefined),[pdfSource,sourcePanels,selectedPaper]);
  const panelKey=useMemo(()=>sourcePanels.length&&panelInsets?JSON.stringify([regionKey,sourcePanels,panelInsets]):"",[regionKey,sourcePanels,panelInsets]);
  const [acceptedPanel,setAcceptedPanel]=useState("");
  useEffect(()=>setAcceptedPanel(""),[panelKey]);
  const panelFlow=useMemo(()=>regionPlan?.map((segment,i)=>{const p=sourcePanels.find(p=>p.page===i+1);return segment.mode==="columns"&&p&&panelKey&&acceptedPanel===panelKey?{...segment,leftFraction:p.outerFraction,gutterPt:p.outerGutterPt,leftPanel:{color:p.color,paddingPt:[0,p.horizontalPaddingPt[1],0,p.horizontalPaddingPt[0]] as [number,number,number,number]}}:segment;}),[regionPlan,sourcePanels,panelKey,acceptedPanel]);
  const noUnderline=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfNoLinkUnderline(pdfSource,reviewEvidence,candidate.children):undefined,[pdfSource,reviewEvidence,candidate]);
  const noUnderlineKey=useMemo(()=>noUnderline?JSON.stringify([reviewEvidence,noUnderline]):"",[reviewEvidence,noUnderline]);
  const [acceptedNoUnderline,setAcceptedNoUnderline]=useState("");
  useEffect(()=>setAcceptedNoUnderline(""),[noUnderlineKey]);
  const baseReviewedDesign=useMemo(()=>candidate&&{...candidate.design,font:reviewFont,paper:selectedPaper||undefined,
    ...(useTexType?texProposal?.design:{}),
    ...(useTexMargins?texProposal?.margins:{}),
    ...(useTexLinks&&texProposal?.linkStyle?{color:texProposal.linkStyle.color}:{}),
    ...((useTexDate&&texProposal?.date||useTexLinks&&texProposal?.linkStyle)?{typography:{...candidate.design.typography,...(useTexDate&&texProposal?.date?{date:texProposal.date}:{}),...(useTexLinks&&texProposal?.linkStyle?{underlineLinks:false}:{})}}:{}),
    ...(linkAccent&&linkAccentKey===acceptedLinkAccent?{color:linkAccent.color}:{}),
    ...(regionPlan&&regionKey===acceptedRegion?{layout:undefined,flowPlan:panelFlow}:{}),
    ...((dateFace&&dateFaceKey===acceptedDateFace||noUnderline&&noUnderlineKey===acceptedNoUnderline)?{typography:{...candidate.design.typography,
      ...(dateFace&&dateFaceKey===acceptedDateFace?{date:dateFace}:{}),...(noUnderline&&noUnderlineKey===acceptedNoUnderline?{underlineLinks:false}:{})}}:{}),
    ...(preserveInset&&insetValid?{marginLeft:chosenInset}:{}),
    ...(sides&&sidesKey===acceptedSides?{marginLeft:sides.leftMm,marginRight:sides.rightMm}:{}),
    ...(panelKey&&acceptedPanel===panelKey?panelInsets:{}),
  },[candidate,reviewFont,selectedPaper,useTexType,texProposal,useTexMargins,useTexLinks,useTexDate,linkAccent,linkAccentKey,acceptedLinkAccent,regionPlan,regionKey,acceptedRegion,panelFlow,dateFace,dateFaceKey,acceptedDateFace,noUnderline,noUnderlineKey,acceptedNoUnderline,preserveInset,insetValid,chosenInset,sides,sidesKey,acceptedSides,panelKey,acceptedPanel,panelInsets]);
  const texFlow=useMemo(()=>texSource&&reviewEvidence&&candidate&&baseReviewedDesign&&useTexType&&useTexMargins?proposeTexEditableFlow(texSource,reviewEvidence,reviewProvenance,candidate.children,baseReviewedDesign):undefined,[texSource,reviewEvidence,reviewProvenance,candidate,baseReviewedDesign,useTexType,useTexMargins]);
  const texFlowKey=useMemo(()=>texFlowConsentKey(reviewEvidence,reviewProvenance,texFlow,baseReviewedDesign),[reviewEvidence,reviewProvenance,texFlow,baseReviewedDesign]);
  const [acceptedTexFlow,setAcceptedTexFlow]=useState("");
  useEffect(()=>setAcceptedTexFlow(""),[texFlowKey]);
  const reviewedDesign=useMemo(()=>baseReviewedDesign&&{...baseReviewedDesign,...(texFlow&&acceptedTexFlow===texFlowKey?{flowPlan:texFlow,layout:undefined}:{})},[baseReviewedDesign,texFlow,acceptedTexFlow,texFlowKey]);
  const emphasisProposals=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfRunEmphasis(pdfSource,reviewEvidence,reviewProvenance,candidate.children):[],[pdfSource,reviewEvidence,reviewProvenance,candidate]);
  const runColorProposals=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfRunColors(pdfSource,reviewEvidence,reviewProvenance,candidate.children,continuations,datePairs):[],[pdfSource,reviewEvidence,reviewProvenance,candidate,continuations,datePairs]);
  const runColorKey=useMemo(()=>runColorProposals.length?JSON.stringify([reviewEvidence,runColorProposals]):"",[reviewEvidence,runColorProposals]);
  const [acceptedRunColor,setAcceptedRunColor]=useState("");
  useEffect(()=>setAcceptedRunColor(""),[runColorKey]);
  const colorProposals=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfColors(pdfSource,reviewEvidence,reviewProvenance,candidate.children,continuations,datePairs,!!runColorKey&&acceptedRunColor===runColorKey,detailPairs):[],[pdfSource,reviewEvidence,reviewProvenance,candidate,continuations,datePairs,runColorKey,acceptedRunColor,detailPairs]);
  const uniformColoredChildren=useMemo(()=>styledChildren&&(preserveColors?applyPdfColors(styledChildren,colorProposals):styledChildren),[styledChildren,preserveColors,colorProposals]);
  const coloredChildren=useMemo(()=>uniformColoredChildren&&(runColorKey&&acceptedRunColor===runColorKey?applyPdfRunColors(uniformColoredChildren,runColorProposals):uniformColoredChildren),[uniformColoredChildren,runColorKey,acceptedRunColor,runColorProposals]);
  const emphasizedChildren=useMemo(()=>{
    if(!coloredChildren)return coloredChildren;
    const emphasis=preserveEmphasis?emphasisProposals:[],styled=preserveEmphasis?applyPdfRunEmphasis(coloredChildren,emphasis):coloredChildren;
    return pdfSource&&reviewEvidence&&candidate&&explicitHistoricalFamily?applyExplicitHistoricalMixedRows(pdfSource,reviewEvidence,reviewProvenance,candidate.children,styled,emphasis,acceptedRunSizes,explicitHistoricalFamily):styled;
  },[coloredChildren,preserveEmphasis,emphasisProposals,pdfSource,reviewEvidence,reviewProvenance,candidate,explicitHistoricalFamily,acceptedRunSizes]);
  const detailStyleProposals=useMemo(()=>pdfSource&&reviewEvidence&&candidate?proposePdfTrailingDetailTypography(pdfSource,reviewEvidence,reviewProvenance,candidate.children,detailPairs,explicitHistoricalFamily):[],[pdfSource,reviewEvidence,reviewProvenance,candidate,detailPairs,explicitHistoricalFamily]);
  const detailStyleKey=useMemo(()=>detailStyleProposals.length?JSON.stringify([reviewEvidence,reviewProvenance,detailStyleProposals]):"",[reviewEvidence,reviewProvenance,detailStyleProposals]);
  const [acceptedDetailStyle,setAcceptedDetailStyle]=useState("");
  useEffect(()=>setAcceptedDetailStyle(""),[detailStyleKey]);
  const detailedChildren=useMemo(()=>emphasizedChildren&&(detailStyleKey&&acceptedDetailStyle===detailStyleKey?applyPdfTrailingDetailTypography(emphasizedChildren,detailStyleProposals):emphasizedChildren),[emphasizedChildren,detailStyleKey,acceptedDetailStyle,detailStyleProposals]);
  const underlineProposals=useMemo(()=>pdfSource&&reviewEvidence&&detailedChildren?proposePdfPlainUnderlines(pdfSource,reviewEvidence,reviewProvenance,detailedChildren):[],[pdfSource,reviewEvidence,reviewProvenance,detailedChildren]);
  const underlineKey=useMemo(()=>underlineProposals.length?JSON.stringify([reviewEvidence,underlineProposals,detailedChildren]):"",[reviewEvidence,underlineProposals,detailedChildren]);
  const [acceptedUnderline,setAcceptedUnderline]=useState("");
  useEffect(()=>setAcceptedUnderline(""),[underlineKey]);
  const underlinedChildren=useMemo(()=>detailedChildren&&(underlineKey&&acceptedUnderline===underlineKey?applyPdfPlainUnderlines(detailedChildren,underlineProposals):detailedChildren),[detailedChildren,underlineKey,acceptedUnderline,underlineProposals]);
  const markerRegions=useMemo(()=>pdfSource?classifyPdfSourceRegions(pdfSource):undefined,[pdfSource]);
  const markerProposals=useMemo(()=>pdfSource&&reviewEvidence&&underlinedChildren&&preserveSizes&&preserveFonts&&reviewedDesign?.paper&&!reviewedDesign.layout&&markerRegions&&(!markerRegions.some(r=>r.mode==="columns")||reviewedDesign.flowPlan)?proposePdfMarkerGeometry(pdfSource,reviewEvidence,reviewProvenance,underlinedChildren,continuations):[],[pdfSource,reviewEvidence,reviewProvenance,underlinedChildren,preserveSizes,preserveFonts,reviewedDesign,markerRegions]);
  const markerKey=useMemo(()=>markerProposals.length?JSON.stringify([reviewEvidence,reviewProvenance,reviewedDesign,markerRegions,underlinedChildren,markerProposals]):"",[reviewEvidence,reviewProvenance,reviewedDesign,markerRegions,underlinedChildren,markerProposals]);
  const [acceptedMarker,setAcceptedMarker]=useState("");
  useEffect(()=>setAcceptedMarker(""),[markerKey,pdfSource]);
  const markerChildren=useMemo(()=>underlinedChildren&&(markerKey&&acceptedMarker===markerKey?applyPdfMarkerGeometry(underlinedChildren,markerProposals):underlinedChildren),[underlinedChildren,markerKey,acceptedMarker,markerProposals]);
  const justificationProposals=useMemo(()=>pdfSource&&reviewEvidence&&markerChildren&&preserveSizes&&preserveFonts&&reviewedDesign?.flowPlan?proposePdfJustification(pdfSource,reviewEvidence,reviewProvenance,markerChildren,continuations):[],[pdfSource,reviewEvidence,reviewProvenance,markerChildren,preserveSizes,preserveFonts,reviewedDesign,continuations]);
  const justificationKey=useMemo(()=>justificationProposals.length?JSON.stringify([reviewEvidence,reviewedDesign,markerChildren,justificationProposals]):"",[reviewEvidence,reviewedDesign,markerChildren,justificationProposals]);
  const [acceptedJustification,setAcceptedJustification]=useState("");
  useEffect(()=>setAcceptedJustification(""),[justificationKey]);
  const justifiedChildren=useMemo(()=>markerChildren&&(justificationKey&&acceptedJustification===justificationKey?applyPdfJustification(markerChildren,justificationProposals):markerChildren),[markerChildren,justificationKey,acceptedJustification,justificationProposals]);
  const pitchProposals=useMemo(()=>pdfSource&&reviewEvidence&&justifiedChildren&&preserveSizes&&preserveFonts?proposePdfLinePitch(pdfSource,reviewEvidence,reviewProvenance,justifiedChildren,continuations,datePairs,reviewedDesign?.paper):[],[pdfSource,reviewEvidence,reviewProvenance,justifiedChildren,preserveSizes,preserveFonts,continuations,datePairs,reviewedDesign?.paper]);
  const pitchKey=useMemo(()=>pitchProposals.length?JSON.stringify([reviewEvidence,justifiedChildren,pitchProposals]):"",[reviewEvidence,justifiedChildren,pitchProposals]);
  useEffect(()=>setAcceptedPitch(""),[pitchKey]);
  const sourceTypedChildren=useMemo(()=>justifiedChildren&&(useTexType&&texProposal?applyTexTypography(justifiedChildren,texProposal,useTexGaps):pitchKey&&acceptedPitch===pitchKey?applyPdfLinePitch(justifiedChildren,pitchProposals):justifiedChildren),[justifiedChildren,useTexType,texProposal,useTexGaps,pitchKey,acceptedPitch,pitchProposals]);
  const texInlineProposals=useMemo(()=>texSource&&reviewEvidence&&candidate&&sourceTypedChildren&&reviewedDesign&&useTexType&&useTexMargins&&texFlowKey&&acceptedTexFlow===texFlowKey?proposeTexInlineHeadings(texSource,reviewEvidence,reviewProvenance,candidate.children,sourceTypedChildren,reviewedDesign,approvedTexHistoricalAlias):[],[texSource,reviewEvidence,reviewProvenance,candidate,sourceTypedChildren,reviewedDesign,useTexType,useTexMargins,texFlowKey,acceptedTexFlow,approvedTexHistoricalAlias]);
  const texInlineKey=useMemo(()=>texInlineProposals.length?JSON.stringify([reviewEvidence,reviewProvenance,texFlowKey,texInlineProposals]):"",[reviewEvidence,reviewProvenance,texFlowKey,texInlineProposals]);
  const [acceptedTexInline,setAcceptedTexInline]=useState("");
  useEffect(()=>setAcceptedTexInline(""),[texInlineKey]);
  const useTexInline=!!texInlineKey&&acceptedTexInline===texInlineKey;
  const pitchReviewedChildren=useMemo(()=>sourceTypedChildren&&(useTexInline&&reviewedDesign?applyTexInlineHeadings(sourceTypedChildren,texInlineProposals,reviewedDesign):sourceTypedChildren),[sourceTypedChildren,useTexInline,texInlineProposals,reviewedDesign]);
  const trackingKey=useMemo(()=>pdfSource&&reviewEvidence&&pitchReviewedChildren&&reviewedDesign&&preserveFonts&&preserveSizes?JSON.stringify([reviewEvidence,pitchReviewedChildren,reviewedDesign]):"",[pdfSource,reviewEvidence,pitchReviewedChildren,reviewedDesign,preserveFonts,preserveSizes]);
  const [trackingReview,setTrackingReview]=useState<{key:string;proposals:SourceTrackingProposal[];accepted:boolean}|null>(null),[trackingPending,setTrackingPending]=useState(false);
  const trackingLatest=useRef("");trackingLatest.current=trackingKey;
  const tracking=trackingKey&&trackingReview?.key===trackingKey?trackingReview:null;
  useEffect(()=>{setTrackingReview(null);setTrackingPending(false);},[trackingKey]);
  async function reviewTracking(){
    if(!trackingKey||!pdfSource||!reviewEvidence||!pitchReviewedChildren||!reviewedDesign||trackingPending)return;
    const key=trackingKey;setTrackingPending(true);setError("");
    try{
      const measure=reviewedDesign.flowPlan?captureRegionParagraphMetrics:captureParagraphMetrics;
      const metrics=await measure({children:pitchReviewedChildren,design:reviewedDesign});
      if(trackingLatest.current!==key)return;
      let proposals=proposePdfSourceTracking(pdfSource,reviewEvidence,reviewProvenance,pitchReviewedChildren,metrics.flatMap(m=>m.tracking?[m.tracking]:[]),reviewedDesign);
      if(proposals.length){try{const after=await measure({children:applyPdfSourceTracking(pitchReviewedChildren,proposals),design:reviewedDesign});
        if(metrics.length!==after.length||metrics.some((m,i)=>m.id!==after[i].id)||proposals.some(p=>!after.some(m=>m.id===p.blockId&&m.singleLine)))proposals=[];
      }catch{proposals=[];}}
      if(trackingLatest.current===key){setTrackingReview({key,proposals,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(trackingLatest.current===key)setError(e instanceof Error?e.message:"Could not measure source tracking.");}
    finally{if(trackingLatest.current===key)setTrackingPending(false);}
  }
  const trackedChildren=useMemo(()=>pitchReviewedChildren&&(tracking?.accepted?applyPdfSourceTracking(pitchReviewedChildren,tracking.proposals):pitchReviewedChildren),[pitchReviewedChildren,tracking]);
  const wordSpaceKey=useMemo(()=>pdfSource&&reviewEvidence&&trackedChildren&&reviewedDesign&&preserveFonts&&preserveSizes?JSON.stringify([reviewEvidence,reviewProvenance,trackedChildren,reviewedDesign]):"",[pdfSource,reviewEvidence,reviewProvenance,trackedChildren,reviewedDesign,preserveFonts,preserveSizes]);
  const [wordSpaceReview,setWordSpaceReview]=useState<{key:string;proposals:PdfExplicitSpaceProposal[];joined:PdfJoinedBlankProposal[];measured:number;eligible:number;joinedEligible:number;accepted:boolean}|null>(null),[wordSpacePending,setWordSpacePending]=useState(false);
  const wordSpaceLatest=useRef("");wordSpaceLatest.current=wordSpaceKey;
  const wordSpaces=wordSpaceKey&&wordSpaceReview?.key===wordSpaceKey?wordSpaceReview:null;
  useEffect(()=>{setWordSpaceReview(null);setWordSpacePending(false);},[wordSpaceKey]);
  async function reviewWordSpaces(){
    if(!wordSpaceKey||!pdfSource||!reviewEvidence||!trackedChildren||!reviewedDesign||wordSpacePending)return;
    const key=wordSpaceKey;setWordSpacePending(true);setError("");
    try{
      const measure=reviewedDesign.flowPlan?captureRegionParagraphMetrics:captureParagraphMetrics;
      const metrics=await measure({children:trackedChildren,design:reviewedDesign});
      if(wordSpaceLatest.current!==key)return;
      const measurements=metrics.flatMap(m=>{
        const refs=reviewProvenance.filter(r=>r.blockId===m.id);
        return m.naturalWords&&refs.length===1?[{...m.naturalWords,sourceId:refs[0].sourceId,blockId:m.id}]:[];
      });
      const wideCandidates=measurements.filter(m=>(Object.hasOwn(historicalPortableFamilies,m.face.font)||!!canonicalWideResource(pdfSource,m.sourceId,m.face))&&(()=>{const proof=provePdfSourceSpaces(pdfSource,m.sourceId);return !!proof?.wideSeparators?.length&&!proveCompletePdfWordWidths(pdfSource,proof,m);})());
      const pinnedShapes=new Map<string,NonNullable<Awaited<ReturnType<typeof measurePinnedHistoricalWords>>>>();
      if(wideCandidates.length<=8)for(const m of wideCandidates){const shape=await (Object.hasOwn(historicalPortableFamilies,m.face.font)?measurePinnedHistoricalWords(m.text,m.face,m.sizePt):measurePinnedVersionedWords(pdfSource,m.sourceId,m.text,m.face,m.sizePt));if(shape)pinnedShapes.set(m.blockId,shape);}
      if(wordSpaceLatest.current!==key)return;
      let proposals=proposePdfExplicitSpaces(pdfSource,reviewEvidence,reviewProvenance,trackedChildren,measurements,pinnedShapes);const eligible=proposals.length;
      if(proposals.length){try{
        const after=await measure({children:applyPdfExplicitSpaces(trackedChildren,proposals),design:reviewedDesign});
        if(!validateMeasuredPdfExplicitSpaces(proposals,metrics,after))proposals=[];
      }catch{proposals=[];}}
      const joinedProposals=proposePdfJoinedBlanks(pdfSource,reviewEvidence,reviewProvenance,trackedChildren,continuations,measurements);
      const joinedEligible=joinedProposals.length;
      let joined:PdfJoinedBlankProposal[]=[];
      if(joinedEligible&&joinedEligible<=8){
        try{
          const base=applyPdfExplicitSpaces(trackedChildren,proposals),before=proposals.length?await measure({children:base,design:reviewedDesign}):metrics;
          const verify=async(candidates:PdfJoinedBlankProposal[])=>{
            const after=await measure({children:applyPdfJoinedBlanks(base,candidates),design:reviewedDesign});
            return validateMeasuredPdfJoinedBlanks(candidates,before,after);
          };
          if(await verify(joinedProposals))joined=joinedProposals;
          else {
            // Positive sentence-gap evidence is independently repeated across
            // rows: verify that cohort together; never retain an isolated
            // positive change after another member fails live remeasurement.
            const cohort=joinedProposals.filter(p=>p.basis==="repeated-sentence-gap");
            for(const group of [...joinedProposals.filter(p=>!p.basis).map(p=>[p]),...(cohort.length?[cohort]:[])]){
              if(wordSpaceLatest.current!==key)return;
              const current=[...joined,...group];if(await verify(current))joined=current;
            }
          }
        }catch{joined=[];}
      }
      if(wordSpaceLatest.current===key){setWordSpaceReview({key,proposals,joined,measured:measurements.length,eligible,joinedEligible,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(wordSpaceLatest.current===key)setError(e instanceof Error?e.message:"Could not measure source word spacing.");}
    finally{if(wordSpaceLatest.current===key)setWordSpacePending(false);}
  }
  const baseReviewedChildren=useMemo(()=>trackedChildren&&(wordSpaces?.accepted?applyPdfJoinedBlanks(applyPdfExplicitSpaces(trackedChildren,wordSpaces.proposals),wordSpaces.joined):trackedChildren),[trackedChildren,wordSpaces]);
  const dividerProofs=useMemo(()=>pdfSource&&reviewEvidence&&baseReviewedChildren&&reviewedDesign&&preserveSizes&&preserveFonts?proposePdfDividers(pdfSource,reviewEvidence,reviewProvenance,baseReviewedChildren,reviewedDesign):[],[pdfSource,reviewEvidence,reviewProvenance,baseReviewedChildren,reviewedDesign,preserveSizes,preserveFonts]);
  const dividerKey=useMemo(()=>dividerProofs.length?JSON.stringify([reviewEvidence,baseReviewedChildren,reviewedDesign,dividerProofs]):"",[reviewEvidence,baseReviewedChildren,reviewedDesign,dividerProofs]);
  const [dividerReview,setDividerReview]=useState<{key:string;proposals:MeasuredDivider[];accepted:boolean}|null>(null),[dividerPending,setDividerPending]=useState(false);
  const dividerLatest=useRef("");dividerLatest.current=dividerKey;
  const divider=dividerKey&&dividerReview?.key===dividerKey?dividerReview:null;
  useEffect(()=>{setDividerReview(null);setDividerPending(false);},[dividerKey]);
  async function reviewSourceDividers(){
    if(!dividerKey||!baseReviewedChildren||!reviewedDesign||dividerPending)return;
    const key=dividerKey;setDividerPending(true);setError("");
    try{const draft={children:baseReviewedChildren,design:reviewedDesign};
      const regional=reviewedDesign.flowPlan?await captureRegionParagraphMetrics(draft):undefined;
      const metrics=regional??await captureParagraphMetrics(draft);
      if(dividerLatest.current!==key)return;
      // A full-width divider can belong to a full-width lead or single
      // source page only, never an independently editable narrow column.
      const proofs=regional?dividerProofs.filter(p=>regional.some(m=>m.id===p.blockId&&m.segment===p.page-1&&(m.region==="main"||m.region==="lead"))):dividerProofs;
      setDividerReview({key,proposals:measurePdfDividers(proofs,metrics),accepted:false});setAccept(false);setConfirmReplace(false);
    }catch(e){if(dividerLatest.current===key)setError(e instanceof Error?e.message:"Could not measure source dividers.");}
    finally{if(dividerLatest.current===key)setDividerPending(false);}
  }
  const reviewedChildren=useMemo(()=>baseReviewedChildren&&(divider?.accepted?applyPdfDividers(baseReviewedChildren,divider.proposals):baseReviewedChildren),[baseReviewedChildren,divider]);
  const [spacingReview,setSpacingReview]=useState<{key:string;gaps:GapProposal[];top?:TopProposal;compact?:CompactLeading;accepted:boolean;topAccepted:boolean}|null>(null);
  const [spacingPending,setSpacingPending]=useState(false);
  const spacingGeneration=useRef(0),spacingLatest=useRef("");
  const spacingKey=useMemo(()=>pdfSource&&reviewEvidence&&reviewedChildren&&reviewedDesign&&preserveFonts&&preserveSizes&&!reviewedDesign.layout&&!reviewedDesign.flowPlan?JSON.stringify([reviewEvidence,reviewedChildren,reviewedDesign]):"",[pdfSource,reviewEvidence,reviewedChildren,reviewedDesign,preserveFonts,preserveSizes]);
  spacingLatest.current=spacingKey;
  const spacing=spacingKey&&spacingReview?.key===spacingKey?spacingReview:null;
  useEffect(()=>{spacingGeneration.current++;setSpacingReview(null);setSpacingPending(false);return()=>{spacingGeneration.current++;};},[spacingKey]);
  async function reviewSourceSpacing(){
    if(!spacingKey||!pdfSource||!reviewEvidence||!reviewedChildren||!reviewedDesign||spacingPending)return;
    const key=spacingKey,generation=++spacingGeneration.current;setSpacingPending(true);setError("");
    try{let metrics=await captureParagraphMetrics({children:reviewedChildren,design:reviewedDesign}), measuredChildren=reviewedChildren;
      if(spacingLatest.current!==key||spacingGeneration.current!==generation)return;
      const candidateCompact=proposeCompactSourceLeading(pdfSource,reviewEvidence,reviewProvenance,reviewedChildren,metrics,datePairs,reviewedDesign);let compact:CompactLeading|undefined;
      if(candidateCompact){const proposed=applyCompactSourceLeading(reviewedChildren,candidateCompact);const measured=await captureParagraphMetrics({children:proposed,design:reviewedDesign});
        if(spacingLatest.current!==key||spacingGeneration.current!==generation)return;
        if(validateCompactSourceLeading(candidateCompact,measured)){compact=candidateCompact;measuredChildren=proposed;metrics=measured;}
      }
      const result=proposePdfSpacing(pdfSource,reviewEvidence,reviewProvenance,measuredChildren,continuations,datePairs,metrics,reviewedDesign);
      setSpacingReview({key,...result,compact,accepted:false,topAccepted:false});setAccept(false);setConfirmReplace(false);
    }catch(e){if(spacingLatest.current===key&&spacingGeneration.current===generation)setError(e instanceof Error?e.message:"Could not measure source spacing.");}
    finally{if(spacingLatest.current===key&&spacingGeneration.current===generation)setSpacingPending(false);}
  }
  const regionalKey=useMemo(()=>pdfSource&&reviewEvidence&&candidate&&reviewedChildren&&reviewedDesign?.flowPlan&&preserveFonts&&preserveSizes?JSON.stringify([reviewEvidence,reviewProvenance,reviewedChildren,reviewedDesign]):"",[pdfSource,reviewEvidence,candidate,reviewProvenance,reviewedChildren,reviewedDesign,preserveFonts,preserveSizes]);
  const [regionalReview,setRegionalReview]=useState<{key:string;pitch:RegionPitch[];gaps:RegionGap[];top:RegionTop[];panel:PanelVerticalGeometry[];display:ReturnType<typeof proposeRegionFirstDisplayBoxes>;third:ReturnType<typeof proposeRegionThirdLeadBaselines>;accepted:boolean}|null>(null),[regionalPending,setRegionalPending]=useState(false);
  const regionalLatest=useRef("");regionalLatest.current=regionalKey;
  const regional=regionalKey&&regionalReview?.key===regionalKey?regionalReview:null;
  useEffect(()=>{setRegionalReview(null);setRegionalPending(false);},[regionalKey]);
  async function reviewRegionalSpacing(){
    if(!regionalKey||!pdfSource||!reviewEvidence||!candidate||!reviewedChildren||!reviewedDesign?.flowPlan||regionalPending)return;
    const key=regionalKey;setRegionalPending(true);setError("");
    try{
      const input={source:pdfSource,review:reviewEvidence,provenance:reviewProvenance,proofChildren:candidate.children,children:reviewedChildren,plan:regionPlan!,dates:datePairs,joins:continuations,details:detailPairs};
      const metrics=await captureRegionParagraphMetrics({children:reviewedChildren,design:reviewedDesign});
      if(regionalLatest.current!==key)return;
      const lead=proposeRegionLead(input,metrics),pitch=[...proposeRegionPitches(input,metrics).filter(p=>!lead.pitch.some(l=>l.blockId===p.blockId)),...lead.pitch];let after=metrics,children=reviewedChildren;
      if(pitch.length){children=applyRegionSpacing(children,pitch,lead.gaps);after=await captureRegionParagraphMetrics({children,design:reviewedDesign});}
      if(regionalLatest.current!==key)return;
      // Reject altered line counts, missing blocks and actual measured
      // single-line ink overlap after applying bounded source pitch.
      if(metrics.length!==after.length||metrics.some((m,i)=>m.id!==after[i].id||m.segment!==after[i].segment||m.region!==after[i].region||m.lines!==after[i].lines))throw Error("Source spacing would change the reviewed line wrapping.");
      const checkInk=(rows:typeof metrics)=>rows.every((m,i)=>{const n=rows[i+1];return !n||m.region!==n.region||m.segment!==n.segment||m.inkDescentPt===undefined||n.inkAscentPt===undefined||n.baseline-n.inkAscentPt>=m.baseline+m.inkDescentPt-.1;});
      if(!checkInk(after))throw Error("Source spacing would overlap measured ink.");
      const measuredGaps=proposeRegionGaps({...input,children},after),gaps=[...lead.gaps.filter(g=>!measuredGaps.some(m=>m.blockId===g.blockId)),...measuredGaps];
      const finalChildren=applyRegionSpacing(children,[],gaps),sameMetrics=(a:typeof metrics,b:typeof metrics)=>a.length===b.length&&a.every((m,i)=>m.id===b[i].id&&m.lines===b[i].lines&&m.segment===b[i].segment&&m.region===b[i].region);
      const final=gaps.length?await captureRegionParagraphMetrics({children:finalChildren,design:reviewedDesign}):after;
      if(!checkInk(final)||!sameMetrics(after,final))throw Error("Source spacing would change the reviewed line wrapping.");
      let top=proposeRegionTopInsets({...input,children:finalChildren},final,reviewedDesign),actualPlan=reviewedDesign.flowPlan,finalMetrics=final;
      if(top.length){try{
        const candidatePlan=applyRegionTopInsets(actualPlan,top),measured=await captureRegionParagraphMetrics({children:finalChildren,design:{...reviewedDesign,flowPlan:candidatePlan}});
        if(!sameMetrics(final,measured)||!checkInk(measured)||top.some(p=>Math.abs((measured.find(m=>m.segment===p.segment)?.baseline??Infinity)-p.sourceBaseline)>.25))top=[];
        else{actualPlan=candidatePlan;finalMetrics=measured;}
      }catch{top=[];}}
      let displayChildren=finalChildren;
      let panel=proposePdfPanelVerticalGeometry({...input,children:finalChildren,actualPlan},finalMetrics);
      if(panel.length){try{
        const adjusted=applyPdfPanelVerticalGeometry(finalChildren,actualPlan,panel);
        const measured=await captureRegionParagraphMetrics({children:adjusted.children,design:{...reviewedDesign,flowPlan:adjusted.flowPlan}});
        if(!sameMetrics(finalMetrics,measured)||!checkInk(measured)||finalMetrics.some((m,i)=>Math.abs(m.baseline-measured[i].baseline)>.25||
           m.lastBaseline!==undefined&&measured[i].lastBaseline!==undefined&&Math.abs(m.lastBaseline-measured[i].lastBaseline!)>.25)||
           panel.some(p=>{const m=measured.find(m=>m.segment===p.segment&&m.region==="left");return Math.abs((m?.panelTop??Infinity)-p.desiredTop)>.25||Math.abs((m?.panelBottom??Infinity)-p.desiredBottom)>.25;}))panel=[];
        else{displayChildren=adjusted.children;actualPlan=adjusted.flowPlan;finalMetrics=measured;}
      }catch{panel=[];}}
      let display=proposeRegionFirstDisplayBoxes({...input,children:displayChildren},finalMetrics,{...reviewedDesign,flowPlan:actualPlan});
      if(display.length){try{
        const initial=display;
        // Probe the independently source-pitched initial physical box.
        // A small actual baseline residual may be caused by the browser's
        // quantized baseline offset, not by font or source layout changes.
        // Only source baseline evidence may correct that residual, twice.
        for(let attempt=0;attempt<2&&display.length;attempt++){
          const candidatePlan=applyRegionFirstDisplayBoxes(actualPlan,display),provisional=await captureRegionParagraphMetrics({children:displayChildren,design:{...reviewedDesign,flowPlan:candidatePlan}},{provisional:true});
          if(regionalLatest.current!==key)return;
          if(!sameMetrics(finalMetrics,provisional)||!checkInk(provisional)){display=[];break;}
          const refined=display.flatMap(({segment,box})=>{const original=initial.find(x=>x.segment===segment);
            const corrected=original&&refineFirstDisplayBox(original.box,box,finalMetrics,provisional);return corrected?[{segment,box:corrected}]:[];});
          const unchanged=JSON.stringify(refined)===JSON.stringify(display);display=refined;if(unchanged)break;
        }
        const compactPlan=applyRegionFirstDisplayBoxes(actualPlan,display),measured=await captureRegionParagraphMetrics({children:displayChildren,design:{...reviewedDesign,flowPlan:compactPlan}});
        if(!sameMetrics(finalMetrics,measured)||!checkInk(measured)||display.some(({segment,box})=>{const a=measured.find(m=>m.segment===segment&&m.id===box.firstId),b=measured.find(m=>m.segment===segment&&m.id===box.nextId);return !a||!b||Math.abs(a.height-box.heightPt)>.05||Math.abs(a.baseline-box.sourceFirstBaselinePt)>.25||Math.abs(b.baseline-box.sourceNextBaselinePt)>.25;}))display=[];
        else{actualPlan=compactPlan;finalMetrics=measured;}
      }catch{display=[];}}
      const third=proposeRegionThirdLeadBaselines({...input,children:displayChildren},finalMetrics,{...reviewedDesign,flowPlan:actualPlan});
      if(regionalLatest.current===key){setRegionalReview({key,pitch,gaps,top,panel,display,third,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(regionalLatest.current===key)setError(e instanceof Error?e.message:"Could not measure regional spacing.");}
    finally{if(regionalLatest.current===key)setRegionalPending(false);}
  }
  const texGeometryKey=useMemo(()=>texSource&&reviewEvidence&&candidate&&reviewedChildren&&reviewedDesign&&useTexType&&useTexMargins&&texProposal&&(texProposal.pitches.length||texProposal.dividers.length||texProposal.topSkip||texProposal.pageTopSkips?.length)?JSON.stringify([reviewEvidence,reviewProvenance,reviewedChildren,reviewedDesign,texProposal.pitches,texProposal.dividers,texProposal.topSkip,texProposal.pageTopSkips,texSource.sourceFlow?.columnEntrance]):"",[texSource,reviewEvidence,candidate,reviewProvenance,reviewedChildren,reviewedDesign,useTexType,useTexMargins,texProposal]);
  const [texGeometryReview,setTexGeometryReview]=useState<{key:string;pitch:TexMeasuredPitch[];gaps:TexMeasuredGap[];dividers:TexMeasuredDivider[];itemize?:TexItemizeMeasuredProposal[];plan?:EditableFlowPlan;accepted:boolean}|null>(null),[texGeometryPending,setTexGeometryPending]=useState(false);
  const texGeometryLatest=useRef("");texGeometryLatest.current=texGeometryKey;
  const texGeometry=texGeometryKey&&texGeometryReview?.key===texGeometryKey?texGeometryReview:null;
  useEffect(()=>{setTexGeometryReview(null);setTexGeometryPending(false);},[texGeometryKey]);
  async function reviewTexGeometry(){
    if(!texGeometryKey||!texSource||!reviewEvidence||!candidate||!reviewedChildren||!reviewedDesign||!texProposal||texGeometryPending)return;
    const key=texGeometryKey;setTexGeometryPending(true);setError("");
    try{
      const measure=reviewedDesign.flowPlan?captureRegionParagraphMetrics:captureParagraphMetrics;
      const provisional=(draft:Parameters<typeof captureParagraphMetrics>[0])=>measure(draft,{provisional:true});
      const original=await provisional({children:reviewedChildren,design:reviewedDesign});
      if(texGeometryLatest.current!==key)return;
      const input:TexMeasuredInput={source:texSource,review:reviewEvidence,refs:reviewProvenance,proofChildren:candidate.children,children:reviewedChildren,typography:texProposal,design:reviewedDesign};
      const firstId=texProposal.topSkip?.blockId,firstNode=reviewedChildren[0],firstMetric=original.find(m=>m.id===firstId);
      if(firstId&&firstNode?.id===firstId&&firstNode.typography?.size!==undefined&&firstMetric?.singleLine&&firstMetric.inkFace){
        input.firstOutline=await measurePinnedTexOutline(firstNode.text,firstMetric.inkFace,firstNode.typography.size);
        if(texGeometryLatest.current!==key)return;
      }
      const sameLines=(a:typeof original,b:typeof original)=>a.length===b.length&&a.every((m,i)=>m.id===b[i].id&&m.lineCount===b[i].lineCount&&m.inlineHeadingOf===b[i].inlineHeadingOf);
      const inkSafe=(a:typeof original)=>a.every((m,i)=>{const n=a[i+1];return !n||("region" in m&&"region" in n&&"segment" in m&&"segment" in n&&(m.region!==n.region||m.segment!==n.segment))||sharesInlineHeadingBaseline(m,n)||m.inkDescentPt===undefined||n.inkAscentPt===undefined||n.baseline-n.inkAscentPt>=m.baseline+m.inkDescentPt-.1;});
      const itemizeProposals=proposeTexItemizeGeometry(texSource,reviewEvidence,reviewProvenance,reviewedChildren,approvedTexHistoricalAlias);
      let itemize=measureTexItemizeGeometry(itemizeProposals,collectTexMarkerMeasurements(itemizeProposals,original));
      let children=reviewedChildren,metrics=original;
      if(itemize.length){try{
        const test=applyTexMeasuredItemize(children,itemize),after=await provisional({children:test,design:reviewedDesign});
        if(sameLines(metrics,after)&&inkSafe(after)){children=test;metrics=after;}else itemize=[];
      }catch{itemize=[];}}
      let compact=proposeTexCompactLeading({...input,children},metrics);
      if(compact.pitch.length){try{
        const test=applyTexMeasuredGeometry(children,compact.pitch,compact.gaps,[]),after=await provisional({children:test,design:reviewedDesign});
        if(sameLines(metrics,after)&&inkSafe(after)){children=test;metrics=after;}else compact={pitch:[],gaps:[]};
      }catch{compact={pitch:[],gaps:[]};}}
      if(texGeometryLatest.current!==key)return;
      const inline=proposeTexInlineLeading({...input,children},metrics);
      if(inline.length&&inline.length<=4){try{
        const test=applyTexMeasuredGeometry(children,inline,[],[]),after=await provisional({children:test,design:reviewedDesign});
        if(sameLines(metrics,after)&&inkSafe(after)&&validateTexInlineLeading(inline,metrics,after)){children=test;metrics=after;compact={...compact,pitch:[...compact.pitch,...inline.map(({blockId,lineHeight})=>({blockId,lineHeight}))]};}
      }catch{/* keep actual ordinary inline layout if source leading is not independently verified */}}
      if(texGeometryLatest.current!==key)return;
      let dividers=proposeTexMeasuredDividers({...input,children},metrics);
      if(dividers.length){try{
        const test=applyTexMeasuredGeometry(children,[],[],dividers),after=await provisional({children:test,design:reviewedDesign});
        if(sameLines(metrics,after)&&inkSafe(after)){children=test;metrics=after;}else dividers=[];
      }catch{dividers=[];}}
      if(texGeometryLatest.current!==key)return;
      let gaps=proposeTexMeasuredGaps({...input,children},metrics);
      if(gaps.length){try{const after=await provisional({children:applyTexMeasuredGeometry(children,[],gaps,[]),design:reviewedDesign});if(!sameLines(metrics,after)||!inkSafe(after))gaps=[];}catch{gaps=[];}}
      const combined=[...compact.gaps.filter(g=>!gaps.some(p=>p.blockId===g.blockId)),...gaps];
      let plan:EditableFlowPlan|undefined;
      let finalChildren=applyTexMeasuredGeometry(applyTexMeasuredItemize(reviewedChildren,itemize),compact.pitch,combined,dividers);
      let finalMetrics=await provisional({children:finalChildren,design:reviewedDesign});
      const top=proposeTexMeasuredTopInsets({...input,children:finalChildren},finalMetrics);
      if(top){
        try{
          const actual=await captureRegionParagraphMetrics({children:finalChildren,design:{...reviewedDesign,flowPlan:top.plan}});
          const sameRegion=(a:typeof finalMetrics,b:typeof actual)=>a.every((m,i)=>!("region" in m)||"segment" in m&&m.region===b[i].region&&m.segment===b[i].segment);
          if(sameLines(finalMetrics,actual)&&sameRegion(finalMetrics,actual)&&inkSafe(actual)&&top.anchors.every(anchor=>{const row=actual.find(m=>m.id===anchor.blockId&&m.segment===anchor.segment);return !!row&&Math.abs(row.baseline-anchor.expectedBaseline)<=.25;})){plan=top.plan;finalMetrics=actual;}
        }catch{/* ordinary source geometry retained if exact top cannot fit */}
      }
      const actualPlan=plan??reviewedDesign.flowPlan;
      if(actualPlan&&finalMetrics.every(m=>"region" in m&&"segment" in m)){
        const column=proposeTexColumnEntrance({...input,children:finalChildren},finalMetrics as RegionParagraphMetric[],actualPlan);
        if(column){
          try{
            const nextCombined=[...combined.filter(g=>!column.gaps.some(p=>p.blockId===g.blockId)),...column.gaps];
            const proposed=applyTexMeasuredGeometry(applyTexMeasuredItemize(reviewedChildren,itemize),compact.pitch,nextCombined,dividers);
            const measured=await captureRegionParagraphMetrics({children:proposed,design:{...reviewedDesign,flowPlan:column.plan}});
            const sameRegion=finalMetrics.every((m,index)=>"region" in m&&"segment" in m&&measured[index]?.region===m.region&&measured[index]?.segment===m.segment);
            if(sameLines(finalMetrics,measured)&&sameRegion&&inkSafe(measured)&&column.anchors.every(anchor=>{
              const row=measured.find(m=>m.id===anchor.blockId&&m.segment===anchor.segment);
              return !!row&&Math.abs(row.baseline-anchor.expectedBaseline)<=.25&&(anchor.expectedPanelTop===undefined||Math.abs((row.panelTop??Infinity)-anchor.expectedPanelTop)<=.25);
            })){
              combined.splice(0,combined.length,...nextCombined);plan=column.plan;finalChildren=proposed;finalMetrics=measured;
            }
          }catch{/* retain the independently checked ordinary spacing */}
        }
      }
      const displayPlan=plan??reviewedDesign.flowPlan;
      if(displayPlan&&finalMetrics.every(m=>"region" in m&&"segment" in m)){
        const display=proposeTexFirstDisplayBox({...input,children:finalChildren},finalMetrics as RegionParagraphMetric[],displayPlan);
        if(display)try{
          let box=display.box,candidatePlan=display.plan;
          for(let attempt=0;attempt<2;attempt++){
            const provisional=await captureRegionParagraphMetrics({children:finalChildren,design:{...reviewedDesign,flowPlan:candidatePlan}},{provisional:true});
            if(texGeometryLatest.current!==key)return;
            const sameRegion=finalMetrics.every((m,index)=>"region" in m&&"segment" in m&&provisional[index]?.region===m.region&&provisional[index]?.segment===m.segment);
            if(!sameLines(finalMetrics,provisional)||!sameRegion||!inkSafe(provisional))throw Error("Compact display would change the reviewed flow.");
            const refined=refineFirstDisplayBox(display.box,box,finalMetrics as RegionParagraphMetric[],provisional);
            if(!refined)throw Error("Compact display needs ordinary flow.");
            if(JSON.stringify(refined)===JSON.stringify(box))break;
            box=refined;candidatePlan=display.plan.map((s,index)=>index===0&&s.mode==="columns"?{...s,firstDisplayBox:box}:s);
          }
          const measured=await captureRegionParagraphMetrics({children:finalChildren,design:{...reviewedDesign,flowPlan:candidatePlan}});
          const first=measured.find(m=>m.id===box.firstId),next=measured.find(m=>m.id===box.nextId);
          const oldNext=finalMetrics.find(m=>m.id===box.nextId);
          const delta=next&&oldNext?next.baseline-oldNext.baseline:NaN;
          const stable=Number.isFinite(delta)&&finalMetrics.every((m,index)=>{
            const n=measured[index];if(!n||n.id!==m.id||!("region" in m)||!("segment" in m)||m.region!==n.region||m.segment!==n.segment)return false;
            const shift=n.segment===0&&n.id!==box.firstId?delta:0;
            return Math.abs(n.baseline-m.baseline-shift)<=.25&&
              (m.lastBaseline===undefined||n.lastBaseline!==undefined&&Math.abs(n.lastBaseline-m.lastBaseline-shift)<=.25)&&
              (!("panelTop" in m)||typeof m.panelTop!=="number"||n.panelTop!==undefined&&Math.abs(n.panelTop-m.panelTop-shift)<=.25);
          });
          if(sameLines(finalMetrics,measured)&&stable&&inkSafe(measured)&&first&&next&&Math.abs(first.baseline-box.sourceFirstBaselinePt)<=.25&&
            Math.abs(next.baseline-box.sourceNextBaselinePt)<=.25&&Math.abs(first.height-box.heightPt)<=.05){plan=candidatePlan;finalMetrics=measured;}
        }catch{/* ordinary reviewed layout is retained */}
      }
      if(plan&&finalMetrics.every(m=>"region" in m&&"segment" in m)){
        const token=proposeTexThirdLeadBaseline({...input,children:finalChildren},finalMetrics as RegionParagraphMetric[],plan);
        if(token)plan=applyThirdLeadBaselines(plan,[{segment:0,token}]);
      }
      try{
        const actual=plan?finalMetrics:await measure({children:finalChildren,design:reviewedDesign});
        if(!sameLines(original,actual)||!inkSafe(actual))throw Error("Authored geometry did not retain measured flow.");
      }catch{compact={pitch:[],gaps:[]};dividers=[];combined.splice(0);plan=undefined;itemize=[];}
      if(texGeometryLatest.current===key){setTexGeometryReview({key,pitch:compact.pitch,gaps:combined,dividers,itemize,plan,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(texGeometryLatest.current===key)setError(e instanceof Error?e.message:"Could not measure authored TeX geometry.");}
    finally{if(texGeometryLatest.current===key)setTexGeometryPending(false);}
  }
  const spacingChildrenBase=useMemo(()=>reviewedChildren&&(texGeometry?.accepted?applyTexMeasuredGeometry(applyTexMeasuredItemize(reviewedChildren,texGeometry.itemize??[]),texGeometry.pitch,texGeometry.gaps,texGeometry.dividers):regional?.accepted?applyRegionSpacing(reviewedChildren,regional.pitch,regional.gaps):spacing?.accepted?applyPdfSpacing(spacing.compact?applyCompactSourceLeading(reviewedChildren,spacing.compact):reviewedChildren,spacing.gaps):reviewedChildren),[reviewedChildren,texGeometry,regional,spacing]);
  const spacingDesignBase=useMemo(()=>reviewedDesign&&{...reviewedDesign,...(texGeometry?.accepted&&texGeometry.plan?{flowPlan:texGeometry.plan}:{}),...(regional?.accepted&&reviewedDesign.flowPlan?{flowPlan:applyRegionTopInsets(reviewedDesign.flowPlan,regional.top)}:{}),...(spacing?.topAccepted&&spacing.top&&(!spacing.compact||spacing.accepted)?{marginTop:spacing.top.marginTopMm}:{})},[reviewedDesign,texGeometry,regional,spacing]);
  const panelResult=useMemo(()=>regional?.accepted&&regional.panel.length&&spacingChildrenBase&&spacingDesignBase?.flowPlan?applyPdfPanelVerticalGeometry(spacingChildrenBase,spacingDesignBase.flowPlan,regional.panel):undefined,[regional,spacingChildrenBase,spacingDesignBase]);
  const spacingChildren=panelResult?.children??spacingChildrenBase;
  const layoutDesign=useMemo(()=>{if(!spacingDesignBase)return spacingDesignBase;const plan=panelResult?.flowPlan??spacingDesignBase.flowPlan;return {...spacingDesignBase,...(plan?{flowPlan:regional?.accepted?applyThirdLeadBaselines(applyRegionFirstDisplayBoxes(plan,regional.display),regional.third):plan}:{})};},[spacingDesignBase,panelResult,regional]);
  // A native-only witness is useful when the unmodified web renderer already
  // matches source baselines. No source page plan or compact box is persisted.
  const nativeAnchorPlan=useMemo(()=>{
    if(!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||layoutDesign.layout)return;
    if(texSource&&texProposal&&useTexType&&useTexMargins&&texGeometry?.accepted&&layoutDesign.flowPlan?.length===1&&layoutDesign.flowPlan[0].mode==="single")return layoutDesign.flowPlan;
    if(!pdfSource||layoutDesign.flowPlan||!preserveFonts||!preserveSizes)return;
    const plan=proposePdfEditableFlow(pdfSource,reviewEvidence,reviewProvenance,candidate.children,{dates:datePairs,continuations,details:detailPairs,allowSinglePage:true});
    return plan?.length===1&&plan[0].mode==="single"?plan:undefined;
  },[pdfSource,texSource,texProposal,useTexType,useTexMargins,texGeometry,reviewEvidence,candidate,spacingChildren,layoutDesign,preserveFonts,preserveSizes,reviewProvenance,datePairs,continuations,detailPairs]);
  const nativeAnchorKey=useMemo(()=>nativeAnchorPlan&&reviewEvidence&&spacingChildren&&layoutDesign?JSON.stringify([reviewEvidence,reviewProvenance,spacingChildren,layoutDesign,nativeAnchorPlan,texProposal]):"",[nativeAnchorPlan,reviewEvidence,reviewProvenance,spacingChildren,layoutDesign,texProposal]);
  const [nativeAnchorReview,setNativeAnchorReview]=useState<{key:string;witness?:NativeDisplayBaselines;accepted:boolean}|null>(null),[nativeAnchorPending,setNativeAnchorPending]=useState(false);
  const nativeAnchorLatest=useRef("");nativeAnchorLatest.current=nativeAnchorKey;
  const nativeAnchor=nativeAnchorKey&&nativeAnchorReview?.key===nativeAnchorKey?nativeAnchorReview:null;
  useEffect(()=>{setNativeAnchorReview(null);setNativeAnchorPending(false);},[nativeAnchorKey]);
  async function reviewNativeAnchor(){
    if(!nativeAnchorKey||!nativeAnchorPlan||(!pdfSource&&!texSource)||!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||nativeAnchorPending)return;
    const key=nativeAnchorKey;setNativeAnchorPending(true);setError("");
    try{
      const regional=await captureRegionParagraphMetrics({children:spacingChildren,design:{...layoutDesign,flowPlan:nativeAnchorPlan}});
      const normal=layoutDesign.flowPlan?regional:await captureParagraphMetrics({children:spacingChildren,design:layoutDesign});
      if(nativeAnchorLatest.current!==key)return;
      const same=normal.length===regional.length&&normal.every((m,i)=>m.id===regional[i].id&&m.lineCount===regional[i].lineCount&&m.inlineHeadingOf===regional[i].inlineHeadingOf&&regional[i].segment===0&&regional[i].region==="main"&&Math.abs(m.baseline-regional[i].baseline)<=.05&&Math.abs(m.height-regional[i].height)<=.05);
      const ink=regional.every((m,i)=>{const n=regional[i+1];return !n||sharesInlineHeadingBaseline(m,n)||m.inkDescentPt===undefined||n.inkAscentPt===undefined||n.baseline-n.inkAscentPt>=m.baseline+m.inkDescentPt-.1;});
      let witness:NativeDisplayBaselines|undefined;
      if(same&&ink&&pdfSource)witness=proposeNativeSourceDisplayBaselines({source:pdfSource,review:reviewEvidence,provenance:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,plan:nativeAnchorPlan,dates:datePairs,joins:continuations,details:detailPairs},regional,layoutDesign);
      else if(same&&ink&&texSource&&texProposal&&useTexType&&useTexMargins&&texGeometry?.accepted){
        const first=spacingChildren[0],metric=regional[0];
        const outline=first?.typography?.size!==undefined&&metric?.inkFace?await measurePinnedTexOutline(first.text,metric.inkFace,first.typography.size):undefined;
        if(nativeAnchorLatest.current!==key)return;
        witness=proposeTexNativeDisplayBaselines({source:texSource,review:reviewEvidence,refs:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,typography:texProposal,design:layoutDesign,firstOutline:outline},regional);
      }
      setNativeAnchorReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);
    }catch(e){if(nativeAnchorLatest.current===key){setNativeAnchorReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify native display baselines.");}}
    finally{if(nativeAnchorLatest.current===key)setNativeAnchorPending(false);}
  }
  const nativeAdvanceDesign=useMemo(()=>layoutDesign?{...layoutDesign,...(nativeAnchor?.accepted&&nativeAnchor.witness?{nativeDisplayBaselines:nativeAnchor.witness}:{})}:layoutDesign,[layoutDesign,nativeAnchor]);
  const nativeAdvanceKind=pdfSource&&preserveFonts&&preserveSizes?"source":texSource&&useTexType&&texProposal?"adopted":undefined;
  const nativeAdvanceKey=useMemo(()=>nativeAdvanceKind&&reviewEvidence&&spacingChildren&&nativeAdvanceDesign?JSON.stringify([nativeAdvanceKind,reviewEvidence,reviewProvenance,spacingChildren,nativeAdvanceDesign,nativeAdvanceKind==="source"?continuations:texProposal,approvedTexHistoricalAlias]):"",[nativeAdvanceKind,reviewEvidence,reviewProvenance,spacingChildren,nativeAdvanceDesign,continuations,texProposal,approvedTexHistoricalAlias]);
  const [nativeAdvanceReview,setNativeAdvanceReview]=useState<{key:string;witness?:NativeAdvanceWitnesses;accepted:boolean;previewAccepted?:boolean}|null>(null),[nativeAdvancePending,setNativeAdvancePending]=useState(false);
  const nativeAdvanceLatest=useRef("");nativeAdvanceLatest.current=nativeAdvanceKey;
  const nativeAdvance=nativeAdvanceKey&&nativeAdvanceReview?.key===nativeAdvanceKey?nativeAdvanceReview:null;
  const selectedNativeAdvance=useMemo(()=>{
    const w=nativeAdvance?.accepted?nativeAdvance.witness:undefined;
    if(w&&w.basis===undefined&&w.rows.length&&nativeAdvance?.previewAccepted)return {...w,sourcePreview:true as const};
    if(!w?.texMarkedGlue?.preview&&!w?.texSentenceGaps&&!w?.rows.some(r=>r.plainRaggedWidthPt!==undefined))return w;
    const result={...w};
    if(nativeAdvance?.previewAccepted&&w.rows.some(r=>r.plainRaggedWidthPt!==undefined))result.texPlainPreview=true;
    if(w.texSentenceGaps)result.texSentenceGaps=nativeAdvance?.previewAccepted?{...w.texSentenceGaps,preview:true}:w.texSentenceGaps;
    if(w.texMarkedGlue?.preview&&!nativeAdvance?.previewAccepted){const {preview:_,...marked}=w.texMarkedGlue;result.texMarkedGlue=marked;}
    return result;
  },[nativeAdvance]);
  useEffect(()=>{setNativeAdvanceReview(null);setNativeAdvancePending(false);},[nativeAdvanceKey]);
  async function reviewNativeAdvances(){
    if(!nativeAdvanceKey||!nativeAdvanceKind||!reviewEvidence||!spacingChildren||!nativeAdvanceDesign||nativeAdvancePending)return;
    const key=nativeAdvanceKey;setNativeAdvancePending(true);setError("");
    try{const witness=nativeAdvanceKind==="source"&&pdfSource?await reviewPdfNativeAdvances(pdfSource,reviewEvidence,reviewProvenance,spacingChildren,continuations,nativeAdvanceDesign):
        nativeAdvanceKind==="adopted"&&texSource&&texProposal&&useTexType?await reviewTexNativeAdoptedAdvances(texSource,reviewEvidence,reviewProvenance,spacingChildren,nativeAdvanceDesign,texProposal,approvedTexHistoricalAlias,undefined,nativeAdvanceDesign.flowPlan?await captureRegionParagraphMetrics({children:spacingChildren,design:nativeAdvanceDesign},{nativePitchInk:true,nativeAdjacentInk:true}):[]):undefined;
      if(nativeAdvanceLatest.current===key){setNativeAdvanceReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(nativeAdvanceLatest.current===key){setNativeAdvanceReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify native lexical advances.");}}
    finally{if(nativeAdvanceLatest.current===key)setNativeAdvancePending(false);}
  }
  const nativeMixedDesign=useMemo(()=>layoutDesign?{...layoutDesign,...(selectedNativeAdvance?{nativeAdvanceWitnesses:selectedNativeAdvance}:{})}:layoutDesign,[layoutDesign,selectedNativeAdvance]);
  const nativeMixedKey=useMemo(()=>pdfSource&&reviewEvidence&&candidate&&spacingChildren&&layoutDesign?.flowPlan&&regionPlan&&regional?.accepted?JSON.stringify([reviewEvidence,reviewProvenance,spacingChildren,nativeMixedDesign,regionPlan,explicitHistoricalFamily,acceptedDateFace]):"",[pdfSource,reviewEvidence,candidate,reviewProvenance,spacingChildren,layoutDesign,nativeMixedDesign,regionPlan,regional,explicitHistoricalFamily,acceptedDateFace]);
  const [nativeMixedReview,setNativeMixedReview]=useState<{key:string;witness?:NativeMixedBaselines;accepted:boolean}|null>(null),[nativeMixedPending,setNativeMixedPending]=useState(false);
  const nativeMixedLatest=useRef("");nativeMixedLatest.current=nativeMixedKey;
  const nativeMixed=nativeMixedKey&&nativeMixedReview?.key===nativeMixedKey?nativeMixedReview:null;
  useEffect(()=>{setNativeMixedReview(null);setNativeMixedPending(false);},[nativeMixedKey]);
  async function reviewNativeMixed(){
    if(!nativeMixedKey||!pdfSource||!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||!nativeMixedDesign||!regionPlan||nativeMixedPending)return;
    const key=nativeMixedKey;setNativeMixedPending(true);setError("");
    try{
      const metrics=await captureRegionParagraphMetrics({children:spacingChildren,design:layoutDesign},{nativePitchInk:true});
      const witness=proposeNativeMixedBaselines({source:pdfSource,review:reviewEvidence,provenance:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,plan:regionPlan,dates:datePairs,joins:continuations,details:detailPairs},metrics,nativeMixedDesign,dateFaceKey&&acceptedDateFace===dateFaceKey?explicitHistoricalFamily:undefined);
      if(nativeMixedLatest.current===key){setNativeMixedReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(nativeMixedLatest.current===key){setNativeMixedReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify native mixed source baseline.");}}
    finally{if(nativeMixedLatest.current===key)setNativeMixedPending(false);}
  }
  const nativePitchDesign=useMemo(()=>layoutDesign?{...layoutDesign,...(nativeAnchor?.accepted&&nativeAnchor.witness?{nativeDisplayBaselines:nativeAnchor.witness}:{}),...(selectedNativeAdvance?{nativeAdvanceWitnesses:selectedNativeAdvance}:{}),...(nativeMixed?.accepted&&nativeMixed.witness?{nativeMixedBaselines:nativeMixed.witness}:{})}:layoutDesign,[layoutDesign,nativeAnchor,selectedNativeAdvance,nativeMixed]);
  const nativePitchKey=useMemo(()=>pdfSource&&reviewEvidence&&candidate&&spacingChildren&&nativePitchDesign?.flowPlan&&regionPlan&&regional?.accepted?JSON.stringify([reviewEvidence,reviewProvenance,spacingChildren,nativePitchDesign,regionPlan]):"",[pdfSource,reviewEvidence,candidate,reviewProvenance,spacingChildren,nativePitchDesign,regionPlan,regional]);
  const [nativePitchReview,setNativePitchReview]=useState<{key:string;witness?:NativePitchWitness;accepted:boolean}|null>(null),[nativePitchPending,setNativePitchPending]=useState(false);
  const nativePitchLatest=useRef("");nativePitchLatest.current=nativePitchKey;
  const nativePitch=nativePitchKey&&nativePitchReview?.key===nativePitchKey?nativePitchReview:null;
  useEffect(()=>{setNativePitchReview(null);setNativePitchPending(false);},[nativePitchKey]);
  async function reviewNativePitch(){
    if(!nativePitchKey||!pdfSource||!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||!nativePitchDesign||!regionPlan||nativePitchPending)return;
    const key=nativePitchKey;setNativePitchPending(true);setError("");
    try{
      const metrics=await captureRegionParagraphMetrics({children:spacingChildren,design:layoutDesign},{nativePitchInk:true});
      const witness=proposeNativePitchWitness({source:pdfSource,review:reviewEvidence,provenance:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,plan:regionPlan,dates:datePairs,joins:continuations,details:detailPairs},metrics,nativePitchDesign);
      if(nativePitchLatest.current===key){setNativePitchReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(nativePitchLatest.current===key){setNativePitchReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify native PDF line pitch.");}}
    finally{if(nativePitchLatest.current===key)setNativePitchPending(false);}
  }
  const regionNativeKey=useMemo(()=>texSource&&texProposal&&useTexType&&useTexMargins&&texGeometry?.accepted&&reviewEvidence&&candidate&&spacingChildren&&nativePitchDesign?.flowPlan&&(nativePitchDesign.flowPlan.length>1||nativePitchDesign.flowPlan.some(s=>s.mode==="columns"))?JSON.stringify([reviewEvidence,reviewProvenance,spacingChildren,nativePitchDesign,texProposal]):"",[texSource,texProposal,useTexType,useTexMargins,texGeometry,reviewEvidence,candidate,reviewProvenance,spacingChildren,nativePitchDesign]);
  const [regionNativeReview,setRegionNativeReview]=useState<{key:string;witness?:NativeAuthoredRegions;accepted:boolean}|null>(null),[regionNativePending,setRegionNativePending]=useState(false);
  const regionNativeLatest=useRef("");regionNativeLatest.current=regionNativeKey;
  const regionNative=regionNativeKey&&regionNativeReview?.key===regionNativeKey?regionNativeReview:null;
  useEffect(()=>{setRegionNativeReview(null);setRegionNativePending(false);},[regionNativeKey]);
  async function reviewNativeRegion(){
    if(!regionNativeKey||!texSource||!texProposal||!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||!nativePitchDesign||regionNativePending)return;
    const key=regionNativeKey;setRegionNativePending(true);setError("");
    try{const metrics=await captureRegionParagraphMetrics({children:spacingChildren,design:nativePitchDesign},{nativePitchInk:true});
      const witness=proposeNativeAuthoredRegions({source:texSource,review:reviewEvidence,refs:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,typography:texProposal,design:nativePitchDesign,approvedHistoricalAlias:approvedTexHistoricalAlias},metrics);
      if(regionNativeLatest.current===key){setRegionNativeReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(regionNativeLatest.current===key){setRegionNativeReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify native authored intervals.");}}
    finally{if(regionNativeLatest.current===key)setRegionNativePending(false);}
  }
  const adjacentDesign=useMemo(()=>nativePitchDesign?{...nativePitchDesign,...(nativePitch?.accepted&&nativePitch.witness?{nativePitchWitness:nativePitch.witness}:{}),...(regionNative?.accepted&&regionNative.witness?{nativeAuthoredRegions:regionNative.witness}:{})}:nativePitchDesign,[nativePitchDesign,nativePitch,regionNative]);
  const adjacentKey=useMemo(()=>pdfSource&&reviewEvidence&&candidate&&spacingChildren&&adjacentDesign?.flowPlan&&adjacentDesign.flowPlan.length>1&&regionPlan&&regional?.accepted?JSON.stringify([reviewEvidence,reviewProvenance,spacingChildren,adjacentDesign,regionPlan,explicitHistoricalFamily]):"",[pdfSource,reviewEvidence,candidate,reviewProvenance,spacingChildren,adjacentDesign,regionPlan,regional,explicitHistoricalFamily]);
  const [adjacentReview,setAdjacentReview]=useState<{key:string;witness?:NativePdfAdjacentWitness;accepted:boolean}|null>(null),[adjacentPending,setAdjacentPending]=useState(false);
  const adjacentLatest=useRef("");adjacentLatest.current=adjacentKey;const adjacent=adjacentKey&&adjacentReview?.key===adjacentKey?adjacentReview:null;
  useEffect(()=>{setAdjacentReview(null);setAdjacentPending(false);},[adjacentKey]);
  async function reviewNativeAdjacent(){
    if(!adjacentKey||!pdfSource||!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||!adjacentDesign||!regionPlan||adjacentPending)return;
    const key=adjacentKey;setAdjacentPending(true);setError("");
    try{const metrics=await captureRegionParagraphMetrics({children:spacingChildren,design:layoutDesign},{nativePitchInk:true,nativeAdjacentInk:true});
      const witness=proposeNativePdfAdjacent({source:pdfSource,review:reviewEvidence,provenance:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,plan:regionPlan,dates:datePairs,joins:continuations,details:detailPairs},metrics,adjacentDesign,explicitHistoricalFamily);
      if(adjacentLatest.current===key){setAdjacentReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(adjacentLatest.current===key){setAdjacentReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify adjacent PDF rows.");}}
    finally{if(adjacentLatest.current===key)setAdjacentPending(false);}
  }
  const styledBlankDesign=useMemo(()=>adjacentDesign?{...adjacentDesign,...(adjacent?.accepted&&adjacent.witness?{nativePdfAdjacent:adjacent.witness}:{})}:adjacentDesign,[adjacentDesign,adjacent]);
  const styledBlankKey=useMemo(()=>pdfSource&&reviewEvidence&&candidate&&spacingChildren&&styledBlankDesign?.flowPlan&&regionPlan&&regional?.accepted?JSON.stringify([reviewEvidence,reviewProvenance,spacingChildren,styledBlankDesign,regionPlan]):"",[pdfSource,reviewEvidence,candidate,reviewProvenance,spacingChildren,styledBlankDesign,regionPlan,regional]);
  const [styledBlankReview,setStyledBlankReview]=useState<{key:string;witness?:NativeStyledBlankWitness;accepted:boolean}|null>(null),[styledBlankPending,setStyledBlankPending]=useState(false);
  const styledBlankLatest=useRef("");styledBlankLatest.current=styledBlankKey;const styledBlank=styledBlankKey&&styledBlankReview?.key===styledBlankKey?styledBlankReview:null;
  useEffect(()=>{setStyledBlankReview(null);setStyledBlankPending(false);},[styledBlankKey]);
  async function reviewStyledBlanks(){
    if(!styledBlankKey||!pdfSource||!reviewEvidence||!candidate||!spacingChildren||!layoutDesign||!styledBlankDesign||!regionPlan||styledBlankPending)return;
    const key=styledBlankKey;setStyledBlankPending(true);setError("");
    try{const metrics=await captureRegionParagraphMetrics({children:spacingChildren,design:layoutDesign},{nativePitchInk:true});
      const witness=proposeNativeStyledBlanks({source:pdfSource,review:reviewEvidence,provenance:reviewProvenance,proofChildren:candidate.children,children:spacingChildren,plan:regionPlan,dates:datePairs,joins:continuations,details:detailPairs},metrics,styledBlankDesign);
      if(styledBlankLatest.current===key){setStyledBlankReview({key,witness,accepted:false});setAccept(false);setConfirmReplace(false);}
    }catch(e){if(styledBlankLatest.current===key){setStyledBlankReview({key,accepted:false});setError(e instanceof Error?e.message:"Could not verify marked source blanks.");}}
    finally{if(styledBlankLatest.current===key)setStyledBlankPending(false);}
  }
  const spacingDesign=useMemo(()=>styledBlankDesign?{...styledBlankDesign,...(styledBlank?.accepted&&styledBlank.witness?{nativeStyledBlanks:styledBlank.witness}:{})}:styledBlankDesign,[styledBlankDesign,styledBlank]);
  const observedFonts=useMemo(()=>pdfSource?[...new Set([
    ...Object.values(pdfSource.observedFaceNames??{}),
    ...pdfSource.evidence.rows.flatMap(row=>row.observedFont?[row.observedFont]:[]),
    ...Object.values(pdfSource.visualEvidence?.rows??{}).flatMap(items=>items.flatMap(item=>item.faceName?[item.faceName]:[])),
  ])].sort():[],[pdfSource]);
  const findings=useMemo(()=>[...new Map([...originalWarnings,...(candidate?.warnings??[])].map(w=>[importWarningKey(w),w])).values()],[originalWarnings,candidate]);
  const corrections=useMemo(()=>originalEvidence&&reviewEvidence?originalEvidence.rows.flatMap((row,index)=>{
    const next=reviewEvidence.rows.find(r=>r.sourceId===row.sourceId);
    const location=(row.page?"Page "+row.page+" · ":"")+row.sourceId;
    if(!next){const date=datePairs.find(p=>p.dateSourceId===row.sourceId),detail=detailPairs.find(p=>p.detailSourceId===row.sourceId),join=continuations.find(p=>continuationSourceIds(p).slice(1).includes(row.sourceId));return [{location,original:row.runs.map(r=>r.text).join(""),proposed:date?"Attached to role "+date.roleSourceId:detail?"Attached as right-side detail to "+detail.labelSourceId:join?"Joined with "+join.firstSourceId:"Omitted source row"}];}
    const nextIndex=reviewEvidence.rows.indexOf(next);
    if(row.kind!==next.kind||index!==nextIndex||JSON.stringify(row.runs)!==JSON.stringify(next.runs))return [{location,original:row.kind+" · source position "+(index+1)+" · "+row.runs.map(run=>run.text).join(""),proposed:next.kind+" · reviewed position "+(nextIndex+1)+" · "+next.runs.map(run=>run.text).join("")}];
    return [];
  }):[],[originalEvidence,reviewEvidence,datePairs,detailPairs,continuations]);
  const requiresReview=!!candidate;
  const applyBlocked=busy||applyingAll||outcomeUnknown||(preserveInset&&!insetValid)||(!(replace?replacement?.name:name.trim()))||(requiresReview&&!accept)||(replace&&(!replacement||replacementUnavailable||!confirmReplace));
  const autoMeasureAttempted=useRef<Set<string>>(new Set());
  useEffect(()=>{if(!candidate)autoMeasureAttempted.current.clear();},[candidate]);
  const hasPresentationPending=Boolean(candidate&&(
    (candidate.design.paper&&candidate.design.paper!==design.paper&&!preservePaper)||
    (pdfSource&&(
      (regionPlan&&regionKey&&acceptedRegion!==regionKey)||
      (panelKey&&acceptedPanel!==panelKey)||
      (runSizeKey&&acceptedRunSize!==runSizeKey)||
      (measured.length>0&&!preserveSizes)||
      (emphasisProposals.length>0&&!preserveEmphasis)||
      (fontProposals.length>0&&!preserveFonts)||
      (preserveFonts&&historicalProposals.length>0&&historicalKey&&acceptedHistorical!==historicalKey)||
      (colorProposals.length>0&&!preserveColors)||
      (runColorKey&&acceptedRunColor!==runColorKey)||
      (linkAccentKey&&acceptedLinkAccent!==linkAccentKey)||
      (noUnderlineKey&&acceptedNoUnderline!==noUnderlineKey)||
      (sidesKey?acceptedSides!==sidesKey:(observedInset!==undefined&&!preserveInset))||
      (dateFaceKey&&acceptedDateFace!==dateFaceKey)||
      (detailStyleKey&&acceptedDetailStyle!==detailStyleKey)||
      (underlineKey&&acceptedUnderline!==underlineKey)||
      (markerKey&&acceptedMarker!==markerKey)||
      (justificationKey&&acceptedJustification!==justificationKey)||
      (pitchKey&&acceptedPitch!==pitchKey)
    ))||
    (texSource&&texProposal&&texKey&&(
      (texProposal.linkStyle&&acceptedTexLinks!==texKey)||
      ((texProposal.rows.length>0||Object.keys(texProposal.design).length>0)&&acceptedTexType!==texKey)||
      (texProposal.margins&&acceptedTexMargins!==texKey)||
      (texFlow&&texFlowKey&&acceptedTexFlow!==texFlowKey)||
      (texInlineProposals.length>0&&texInlineKey&&acceptedTexInline!==texInlineKey)||
      (texProposal.date&&acceptedTexDate!==texKey)||
      (!!texProposal.gaps.length&&useTexType&&acceptedTexGaps!==texKey)
    ))
  ));
  const hasMeasurePass1Pending=Boolean(candidate&&(
    (trackingKey&&(!tracking?!autoMeasureAttempted.current.has("track:"+trackingKey):(tracking.proposals.length>0&&!tracking.accepted)))||
    (wordSpaceKey&&(!wordSpaces?!autoMeasureAttempted.current.has("word:"+wordSpaceKey):((wordSpaces.proposals.length>0||wordSpaces.joined.length>0)&&!wordSpaces.accepted)))||
    (dividerKey&&(!divider?!autoMeasureAttempted.current.has("div:"+dividerKey):(divider.proposals.length>0&&!divider.accepted)))||
    (texGeometryKey&&(!texGeometry?!autoMeasureAttempted.current.has("tex:"+texGeometryKey):((texGeometry.pitch.length||texGeometry.gaps.length||texGeometry.dividers.length||texGeometry.itemize?.length||texGeometry.plan)&&!texGeometry.accepted)))
  ));
  const hasMeasurePass2Pending=Boolean(candidate&&(
    (spacingKey&&(!spacing?!autoMeasureAttempted.current.has("sp:"+spacingKey):(((spacing.gaps.length>0||!!spacing.compact)&&!spacing.accepted)||(!!spacing.top&&!spacing.topAccepted&&(!spacing.compact||spacing.accepted)))))||
    (regionalKey&&(!regional?!autoMeasureAttempted.current.has("reg:"+regionalKey):((regional.pitch.length||regional.gaps.length||regional.top.length||regional.panel.length||regional.display.length||regional.third.length)&&!regional.accepted)))
  ));
  const hasDetectedProposals=Boolean(
    regionGrouping.length>0||groupingProposals.length>0||continuationProposals.length>0||dateProposals.length>0||detailProposals.length>0||
    hasPresentationPending||hasMeasurePass1Pending||hasMeasurePass2Pending
  );
  useEffect(()=>{
    if(autoApplyPhase==="idle"||busy||outcomeUnknown||!candidate)return;
    if(autoApplyPhase==="presentation"){
      let changed=false;
      if(candidate.design.paper&&candidate.design.paper!==design.paper&&!preservePaper){setPreservePaper(true);changed=true;}
      if(pdfSource){
        if(regionPlan&&regionKey&&acceptedRegion!==regionKey){setAcceptedRegion(regionKey);changed=true;}
        if(panelKey&&acceptedPanel!==panelKey){setAcceptedPanel(panelKey);changed=true;}
        if(runSizeKey&&acceptedRunSize!==runSizeKey){setAcceptedRunSize(runSizeKey);changed=true;}
        if(measured.length>0&&!preserveSizes){setPreserveSizes(true);changed=true;}
        if(emphasisProposals.length>0&&!preserveEmphasis){setPreserveEmphasis(true);changed=true;}
        if(fontProposals.length>0&&!preserveFonts){setPreserveFonts(true);changed=true;}
        if(preserveFonts&&historicalProposals.length>0&&historicalKey&&acceptedHistorical!==historicalKey){setAcceptedHistorical(historicalKey);changed=true;}
        if(colorProposals.length>0&&!preserveColors){setPreserveColors(true);changed=true;}
        if(runColorKey&&acceptedRunColor!==runColorKey){setAcceptedRunColor(runColorKey);changed=true;}
        if(linkAccentKey&&acceptedLinkAccent!==linkAccentKey){setAcceptedLinkAccent(linkAccentKey);changed=true;}
        if(noUnderlineKey&&acceptedNoUnderline!==noUnderlineKey){setAcceptedNoUnderline(noUnderlineKey);changed=true;}
        if(sidesKey){
          if(acceptedSides!==sidesKey){setAcceptedSides(sidesKey);changed=true;}
        }else if(observedInset!==undefined&&!preserveInset){
          setPreserveInset(true);changed=true;
        }
        if(dateFaceKey&&acceptedDateFace!==dateFaceKey){setAcceptedDateFace(dateFaceKey);changed=true;}
        if(detailStyleKey&&acceptedDetailStyle!==detailStyleKey){setAcceptedDetailStyle(detailStyleKey);changed=true;}
        if(underlineKey&&acceptedUnderline!==underlineKey){setAcceptedUnderline(underlineKey);changed=true;}
        if(markerKey&&acceptedMarker!==markerKey){setAcceptedMarker(markerKey);changed=true;}
        if(justificationKey&&acceptedJustification!==justificationKey){setAcceptedJustification(justificationKey);changed=true;}
        if(pitchKey&&acceptedPitch!==pitchKey){setAcceptedPitch(pitchKey);changed=true;}
      }
      if(texSource&&texProposal&&texKey){
        if(texProposal.linkStyle&&acceptedTexLinks!==texKey){setAcceptedTexLinks(texKey);changed=true;}
        if((texProposal.rows.length>0||Object.keys(texProposal.design).length>0)&&acceptedTexType!==texKey){setAcceptedTexType(texKey);changed=true;}
        if(texProposal.margins&&acceptedTexMargins!==texKey){setAcceptedTexMargins(texKey);changed=true;}
        if(texFlow&&texFlowKey&&acceptedTexFlow!==texFlowKey){setAcceptedTexFlow(texFlowKey);changed=true;}
        if(texInlineProposals.length>0&&texInlineKey&&acceptedTexInline!==texInlineKey){setAcceptedTexInline(texInlineKey);changed=true;}
        if(texProposal.date&&acceptedTexDate!==texKey){setAcceptedTexDate(texKey);changed=true;}
        if(texProposal.gaps.length>0&&useTexType&&acceptedTexGaps!==texKey){setAcceptedTexGaps(texKey);changed=true;}
      }
      if(!changed)setAutoApplyPhase("measure-pass-1");
      return;
    }
    if(autoApplyPhase==="measure-pass-1"){
      if(trackingPending||wordSpacePending||dividerPending||texGeometryPending)return;
      if(trackingKey){
        if(!tracking&&!autoMeasureAttempted.current.has("track:"+trackingKey)){autoMeasureAttempted.current.add("track:"+trackingKey);void reviewTracking();return;}
        if(tracking?.proposals.length&&!tracking.accepted){setTrackingReview({...tracking,accepted:true});return;}
      }
      if(wordSpaceKey){
        if(!wordSpaces&&!autoMeasureAttempted.current.has("word:"+wordSpaceKey)){autoMeasureAttempted.current.add("word:"+wordSpaceKey);void reviewWordSpaces();return;}
        if((wordSpaces?.proposals.length||wordSpaces?.joined.length)&&wordSpaces&&!wordSpaces.accepted){setWordSpaceReview({...wordSpaces,accepted:true});return;}
      }
      if(dividerKey){
        if(!divider&&!autoMeasureAttempted.current.has("div:"+dividerKey)){autoMeasureAttempted.current.add("div:"+dividerKey);void reviewSourceDividers();return;}
        if(divider?.proposals.length&&!divider.accepted){setDividerReview({...divider,accepted:true});return;}
      }
      if(texGeometryKey){
        if(!texGeometry&&!autoMeasureAttempted.current.has("tex:"+texGeometryKey)){autoMeasureAttempted.current.add("tex:"+texGeometryKey);void reviewTexGeometry();return;}
        if(texGeometry&&(texGeometry.pitch.length||texGeometry.gaps.length||texGeometry.dividers.length||texGeometry.itemize?.length||texGeometry.plan)&&!texGeometry.accepted){setTexGeometryReview({...texGeometry,accepted:true});return;}
      }
      setAutoApplyPhase("measure-pass-2");
      return;
    }
    if(autoApplyPhase==="measure-pass-2"){
      if(spacingPending||regionalPending)return;
      if(spacingKey){
        if(!spacing&&!autoMeasureAttempted.current.has("sp:"+spacingKey)){autoMeasureAttempted.current.add("sp:"+spacingKey);void reviewSourceSpacing();return;}
        if(spacing&&(((spacing.gaps.length>0||!!spacing.compact)&&!spacing.accepted)||(!!spacing.top&&!spacing.topAccepted))){
          setSpacingReview({...spacing,accepted:spacing.accepted||spacing.gaps.length>0||!!spacing.compact,topAccepted:spacing.topAccepted||!!spacing.top});
          return;
        }
      }
      if(regionalKey){
        if(!regional&&!autoMeasureAttempted.current.has("reg:"+regionalKey)){autoMeasureAttempted.current.add("reg:"+regionalKey);void reviewRegionalSpacing();return;}
        if(regional&&(regional.pitch.length||regional.gaps.length||regional.top.length||regional.panel.length||regional.display.length||regional.third.length)&&!regional.accepted){
          setRegionalReview({...regional,accepted:true});return;
        }
      }
      setAutoApplyPhase("idle");
    }
  });
  async function create(){
    if(!candidate||applyBlocked||committing.current)return;
    committing.current=true;setBusy(true);setError("");
    const outChildren=autoPdf?.children??spacingChildren!;
    const outDesign=autoPdf?.design??spacingDesign!;
    try{await apply({name:replace?replacement!.name:name.trim(),folderId:replace?replacement!.folderId:folderId,children:outChildren,design:outDesign},replace?replacement!:undefined);}
    catch(e){if(e instanceof ImportOutcomeUnknown)setOutcomeUnknown(true);captureAnalyticsEvent("import_failed",{reason:"save"});setError(e instanceof Error?e.message:"Could not create resume.");setBusy(false);}
    finally{committing.current=false;}
  }
  const state=busy||applyingAll?"loading":outcomeUnknown?"blocked":error?"retry":candidate?(!accept?"warning":"success"):file?"selected":"empty";
  const counts=useMemo(()=>candidate?importCounts(autoPdf?.children??candidate.children):null,[candidate,autoPdf]);
  const missingPaths=useMemo(()=>[...new Set(issues.filter(issue=>issue.kind!=="unsupported"&&issue.path&&!additional.has(issue.path)).map(issue=>issue.path!))],[issues,additional]);
  const texGroups=useMemo(()=>groupTexIssues(issues.filter(issue=>issue.kind!=="missing-content")),[issues]);
  const fontGroups=texGroups.filter(group=>group.category==="fonts");
  const layoutGroups=texGroups.filter(group=>group.category==="layout");
  const layoutNotices=Number(!!paperWarning)+Number(candidate?.detail==="Editable TeX source")+Number(restaged);
  const findingCount=issues.length+layoutNotices+findings.length+(pdfSource?.warnings.length??0);
  const previewDraft=useMemo(()=>autoPdf?{children:autoPdf.children,design:autoPdf.design}:spacingChildren&&spacingDesign?{children:spacingChildren,design:spacingDesign}:null,[autoPdf,spacingChildren,spacingDesign]);
  return <TransferDialog open onClose={()=>{if(!committing.current){active.current?.abort();close()}}} title="Import resume" stage={stages[stage]} state={state}
      appearance={{dark,scheme}} className={candidate?"transfer-import-review":undefined} preview={candidate?<Collapsible open={previewVisible} onOpenChange={setPreviewVisible}>
        <CollapsibleTrigger asChild><Button variant="outline" type="button" aria-label={previewVisible?"Hide candidate preview":"Show candidate preview"}>{previewVisible?"Hide preview":"Show preview"}</Button></CollapsibleTrigger>
        <CollapsibleContent><h3 className="import-preview-title">Candidate preview</h3><p className="import-preview-note">{autoPdf?"Auto-structured candidate preview · verify before saving":"Editable candidate preview · not source fidelity"}</p>{previewDraft&&<ReviewPreview readonly pageNavigation draft={previewDraft}/>}</CollapsibleContent>
      </Collapsible>:<TransferPaper working={busy}>{file?<div className="transfer-paper-selected"><strong>{file.name}</strong><p>{Math.ceil(file.size/1024)} KB</p><p>Select “Read and review” to inspect locally before creating a draft.</p></div>:"Choose a resume to review"}</TransferPaper>}
      actions={<><Button variant="ghost" type="button" disabled={committing.current} onClick={()=>{active.current?.abort();close()}}>{outcomeUnknown?"Close and inspect workspace":"Cancel"}</Button>{candidate?<Button aria-label={replace?"Replace saved resume":"Create imported resume"} disabled={applyBlocked} onClick={()=>void create()}>{replace?"Replace resume":"Create draft"}</Button>:<Button disabled={!file||busy} onClick={()=>void read()}>{busy?<><Spinner/>Reading…</>:stage===0?"Read and review":"Retry read"}</Button>}</>}>
    {candidate?<small className="import-review-step">2 / 3 · Review</small>:<TransferSteps labels={stages} current={stage}/>}
    <div className={candidate?"import-file-row":undefined}><div className={candidate?"import-file-change":undefined}><Field><FieldLabel htmlFor="import-resume-file">{candidate?"Change":"Resume file"}</FieldLabel><Input aria-label="Resume file" ref={fileInputRef} id="import-resume-file" type="file" accept=".pdf,.tex,.zip,.json,application/json" disabled={busy||outcomeUnknown} onChange={e=>reset(e.target.files?.[0]??null)}/><FieldDescription>PDF, TeX source, ZIP project or extracted evidence JSON. Files stay local; TeX is never executed. Image-only PDFs need OCR; DOCX requires extracted JSON.</FieldDescription></Field></div>
    {file&&<TransferFileTile name={file.name} detail={candidate?((previewDraft?.design?.paper??"A4")+" · "+(guest?"New guest draft":replace?"Replace saved revision":"New private resume")):Math.ceil(file.size/1024)+" KB"}/>}</div>
    {!candidate&&!busy&&<Collapsible><CollapsibleTrigger asChild><Button type="button" variant="ghost">How to obtain evidence JSON</Button></CollapsibleTrigger>
      <CollapsibleContent><p>Ask your AI to extract the authorized source as the input to the Resume AI MCP <code>import_stage</code> tool, and save that input as a <code>.json</code> file. Do not use the returned candidate tree. Keep the rows in verified reading order and do not invent dates or URLs.</p>
        <p>Example (fictional; source IDs are unique):</p><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify({format:"other",rows:[{sourceId:"name",kind:"header",runs:[{text:"Example Person"}]},{sourceId:"summary",kind:"paragraph",runs:[{text:"Example experience"}]}]},null,2)}</pre>
      </CollapsibleContent></Collapsible>}
    {entries.length>1&&<Field><FieldLabel>Main TeX file</FieldLabel>{entries.map(item=><Button key={item} variant={entry===item?"default":"outline"} disabled={busy||outcomeUnknown} onClick={()=>{if(entry!==item){setEntry(item);invalidateReview();}}}>{item}</Button>)}</Field>}
    {issues.filter(issue=>issue.kind==="missing-content").map((issue,i)=><TransferFinding severity="blocked" title="Missing source content" key={i}>{sourceLabel(issue)}</TransferFinding>)}
    {!candidate&&<><TexIssueGroups groups={texGroups}/>{paperWarning&&<TransferFinding severity="warning" title="Paper declaration">{paperWarning}</TransferFinding>}{restaged&&<TransferFinding severity="warning" title="Source changed">Destination and font choices are retained. If source rows changed, review their grouping and corrections again before saving.</TransferFinding>}</>}
    {(missingPaths.length>0||additional.size>0)&&<Field>
      <FieldLabel htmlFor="import-recover-path">Add missing project files</FieldLabel>
      {missingPaths.length>0&&<><NativeSelect id="import-recover-path" value={assetPath} disabled={busy||outcomeUnknown} onChange={e=>setAssetPath(e.target.value)}>{missingPaths.map(path=><NativeSelectOption key={path} value={path}>{path}</NativeSelectOption>)}</NativeSelect>
      <FieldLabel htmlFor="import-recover-file">File for selected path</FieldLabel><Input id="import-recover-file" type="file" disabled={busy||outcomeUnknown||!assetPath} onChange={e=>{void addAsset(e.target.files?.[0]??null);e.target.value="";}}/></>}
      {[...additional.keys()].map(path=><div key={path}><small>{path}</small><Button variant="ghost" disabled={busy||outcomeUnknown} onClick={()=>{setAdditional(prev=>{const next=new Map(prev);next.delete(path);return next;});setAssetPath(path);invalidateReview();}}>Remove</Button></div>)}
      <FieldDescription>Files are read locally at the exact chosen source path. Retry to review the recovered content.</FieldDescription>
    </Field>}
    {error&&<TransferFinding severity="blocked" title="Could not continue">{error}</TransferFinding>}
    {candidate&&counts&&<div className="import-review-content" inert={busy||applyingAll||outcomeUnknown}>
      <div className="import-review-overview"><h3>Review changes</h3><span className="import-count" role="status">{findingCount} {findingCount===1?"finding":"findings"}</span></div>
      <ImportReviewSection title="Fonts & substitutions" detail={fontGroups.length===1&&fontGroups[0].representative.fontMatch?fontGroups[0].representative.fontMatch+" · "+fontGroups[0].occurrences.length:fontGroups.length?String(fontGroups.reduce((n,g)=>n+g.occurrences.length,0))+" notices":reviewFont}>
        <TexIssueGroups groups={fontGroups}/>
      <Field><FieldLabel htmlFor="import-review-font">Font for editable draft</FieldLabel><NativeSelect id="import-review-font" value={reviewFont} onChange={e=>{setReviewFont(e.target.value);setAutoPdf(null);clearTexReview();setPreserveFonts(false);setAccept(false);setConfirmReplace(false);}}>{[...new Set([reviewFont,design.font||"Inter","Inter","Instrument Sans","Noto Sans","Space Grotesk","Source Serif 4",...Object.keys(historicalPortableFamilies),...issues.flatMap(issue=>[issue.fontMatch,issue.proposedFallback].filter((font):font is string=>!!font&&isResumeFont(font))),...(originalEvidence?.rows.flatMap(row=>row.observedFont&&isResumeFont(row.observedFont)?[row.observedFont]:[])??[])])].map(font=><NativeSelectOption key={font} value={font}>{font}</NativeSelectOption>)}</NativeSelect><FieldDescription>Choose a substitute if the original font was not verified.</FieldDescription></Field>
      {!!texHistoricalOptions.length&&<Field><FieldLabel htmlFor="review-tex-font-version">Declared TeX font version</FieldLabel><NativeSelect id="review-tex-font-version" value={texHistoricalOptions.includes(texHistoricalChoice)?texHistoricalChoice:""} onChange={e=>{setTexHistoricalChoice(e.target.value);setAcceptedTexType("");setAcceptedTexMargins("");setAcceptedTexDate("");setAcceptedTexGaps("");setAccept(false);setConfirmReplace(false);}}><NativeSelectOption value="">Current declared family (source version unspecified)</NativeSelectOption>{texHistoricalOptions.map(font=><NativeSelectOption key={font} value={font}>{font} — explicitly select this known source version</NativeSelectOption>)}</NativeSelect><FieldDescription>TeX family names do not prove a historical font version. Select a separately licensed version only if you know the source used it. No source font files are imported.</FieldDescription></Field>}
      {texProposal?.linkStyle&&<Field orientation="horizontal"><Checkbox id="review-tex-links" checked={useTexLinks} onCheckedChange={v=>{setAcceptedTexLinks(v===true?texKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-links">Use verified TeX link styling: {texProposal.linkStyle.color}, no underline</FieldLabel><FieldDescription>Literal hyperref colorlinks, matching named accent and zero PDF border were independently recognized. Unknown settings are not inferred.</FieldDescription></Field>}
      {texProposal&&(texProposal.rows.length>0||Object.keys(texProposal.design).length>0)&&<Field>
        <div className="row"><Checkbox id="review-tex-type" checked={useTexType} onCheckedChange={v=>{setAcceptedTexType(v===true?texKey:"");setAcceptedTexGaps("");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-type">Use declared TeX typography ({texProposal.rows.length} rows)</FieldLabel></div>
        <FieldDescription>Exact named local family and literal standard article size settings. Font bytes and actual TeX layout are not inferred.</FieldDescription>
      </Field>}
      {observedFonts.length>0&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Review observed font mappings ({observedFonts.length})</Button></CollapsibleTrigger><CollapsibleContent>
        {observedFonts.map(name=>{const suggestion=pdfFontSuggestion(name);return <TransferFinding severity="warning" title="Source font" key={name}>
          <TransferSummary items={[{label:"Observed face",value:name},{label:"Closest local option",value:suggestion?.family??reviewFont},{label:"Basis",value:suggestion?.basis??"Unknown font; use the selected fallback, not a verified match."}]}/>
          {suggestion&&<Button variant="outline" onClick={()=>{setReviewFont(suggestion.family);setPreserveFonts(false);setAccept(false);setConfirmReplace(false);}}>Use {suggestion.family} as editable fallback</Button>}
        </TransferFinding>})}
      </CollapsibleContent></Collapsible>}
      {pdfSource?.observedFaceNames&&<Field>
        {fontProposals.length>0&&<div className="row"><Checkbox id="preserve-import-fonts" checked={preserveFonts} onCheckedChange={v=>{setPreserveFonts(v===true);if(v!==true){setAcceptedHistorical("");setExplicitHistorical(null);}setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-fonts">Use exact-name bundled source faces ({fontProposals.length} rows)</FieldLabel></div>}
        <FieldDescription>{fontProposals.length>0?([ ...new Set(fontProposals.map(p=>p.name)) ].join(", ")+". "):""}Embedded font names matched to local bundled families, weights and italic faces; not proof of font version or exact glyph metrics. Mixed, changed, unsupported or inherited rows keep the selected draft font. No font files are imported.</FieldDescription>
      </Field>}
      {!!historicalOptions.length&&<Field><FieldLabel>Source font versions</FieldLabel>
        {!!historicalProposals.length&&<div className="row"><Checkbox id="review-pdf-historical-versions" disabled={!preserveFonts} checked={!!preserveFonts&&acceptedHistorical===historicalKey} onCheckedChange={v=>{setAcceptedHistorical(v===true?historicalKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-pdf-historical-versions">Use corroborated historical source versions ({historicalProposals.length} rows)</FieldLabel></div>}
        {!!historicalProposals.length&&<TransferSummary items={[...new Set(historicalProposals.map(p=>p.familyKey))].map(family=>({label:family,value:historicalProposals.filter(p=>p.familyKey===family).length+" reviewed rows"}))}/>}
        <FieldDescription>Version metadata and independently measured glyph widths support these candidates. Uncorroborated or mixed faces keep their current reviewed family; no embedded source font binaries are imported.</FieldDescription>
        <FieldLabel htmlFor="review-pdf-explicit-font-version">Explicit choice for unresolved face versions</FieldLabel><NativeSelect id="review-pdf-explicit-font-version" disabled={!preserveFonts} value={explicitHistoricalFamily??""} onChange={e=>{setExplicitHistorical(e.target.value?{key:historicalKey,family:e.target.value}:null);setAccept(false);setConfirmReplace(false);}}><NativeSelectOption value="">Keep unresolved faces at their current version</NativeSelectOption>{historicalOptions.map(family=><NativeSelectOption key={family} value={family}>{family} — I know my source used this version</NativeSelectOption>)}</NativeSelect><FieldDescription>An explicit choice also covers reviewed compatible face styles and separately accepted date and right-side detail typography where automatic evidence was insufficient. Changing the font requires remeasurement of layout.</FieldDescription>
      </Field>}
      {emphasisProposals.length>0&&<Field><div className="row"><Checkbox id="preserve-import-emphasis" checked={preserveEmphasis} onCheckedChange={v=>{setPreserveEmphasis(v===true);setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-emphasis">Use verified mixed source emphasis ({emphasisProposals.length} rows)</FieldLabel></div>
        <FieldDescription>Only exact same-family 400/700 face spans map to editable bold and italic. Other weights, families and unsupported decorations are not inferred; text, run boundaries and link targets stay unchanged.</FieldDescription>
        <Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Inspect proposed emphasis</Button></CollapsibleTrigger><CollapsibleContent>
          {emphasisProposals.map(proposal=><TransferSummary key={proposal.sourceId} items={[{label:"Source",value:"Page "+proposal.page+" · "+proposal.sourceId},{label:"Proposed",value:proposal.marks.map(mark=>(reviewEvidence?.rows.find(row=>row.sourceId===proposal.sourceId)?.runs[mark.index]?.text??"")+" · "+[mark.bold?"bold":"",mark.italic?"italic":""].filter(Boolean).join(" + ")).join(" / ")}]}/>)}
        </CollapsibleContent></Collapsible>
      </Field>}
      {colorProposals.length>0&&<Field orientation="horizontal"><Checkbox id="preserve-import-colors" checked={preserveColors} onCheckedChange={v=>{setPreserveColors(v===true);setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-colors">Use measured uniform source text colors ({colorProposals.length} rows)</FieldLabel><FieldDescription>Only unchanged or exactly replayed reviewed rows with one verified color. Mixed runs and inherited colors may differ from the source.</FieldDescription></Field>}
      {runColorProposals.length>0&&<Field orientation="horizontal"><Checkbox id="preserve-import-run-colors" checked={acceptedRunColor===runColorKey} onCheckedChange={v=>{setAcceptedRunColor(v===true?runColorKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-run-colors">Use verified mixed source run colors ({runColorProposals.length} rows)</FieldLabel><FieldDescription>Only unchanged or exactly replayed reviewed runs with exact glyph colors and link targets. No inferred or split links.</FieldDescription></Field>}
      {noUnderline&&<Field orientation="horizontal"><Checkbox id="preserve-source-link-decoration" checked={acceptedNoUnderline===noUnderlineKey} onCheckedChange={v=>{setAcceptedNoUnderline(v===true?noUnderlineKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-source-link-decoration">Use verified source links without underlines ({noUnderline.count} links)</FieldLabel><FieldDescription>Exact borderless source annotations and independently measured nearby page graphics prove no underline. Unsupported or changed links keep the existing style.</FieldDescription></Field>}
      {linkAccent&&<Field orientation="horizontal"><Checkbox id="preserve-import-link-accent" checked={acceptedLinkAccent===linkAccentKey} onCheckedChange={v=>{setAcceptedLinkAccent(v===true?linkAccentKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-link-accent">Use verified source link accent: {linkAccent.color} ({linkAccent.count} links)</FieldLabel><FieldDescription>Every exact source link has this same measured text color. This changes the template accent too.</FieldDescription></Field>}
      </ImportReviewSection>
      <ImportReviewSection title="Layout & assets" detail={String(layoutGroups.reduce((n,g)=>n+g.occurrences.length,0)+layoutNotices+(pdfSource?.warnings.length??0))}>
        <TexIssueGroups groups={layoutGroups}/>
        {paperWarning&&<TransferFinding severity="warning" title="Paper declaration">{paperWarning}</TransferFinding>}
        {candidate.detail==="Editable TeX source"&&<TransferFinding severity="warning" title="TeX layout review">Only supported content is parsed. Original layout and asset placement are not guaranteed.</TransferFinding>}
        {restaged&&<TransferFinding severity="warning" title="Source changed">Destination and font choices are retained. If source rows changed, review their grouping and corrections again before saving.</TransferFinding>}
      {texProposal?.margins&&<Field><div className="row"><Checkbox id="review-tex-margins" checked={useTexMargins} onCheckedChange={v=>{setAcceptedTexMargins(v===true?texKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-margins">Use declared TeX margins: {texProposal.margins.marginTop} / {texProposal.margins.marginRight} / {texProposal.margins.marginBottom} / {texProposal.margins.marginLeft} mm</FieldLabel></div><FieldDescription>Literal top/right/bottom/left geometry, available only with matching reviewed source paper.</FieldDescription></Field>}
      {texFlow&&<Field><div className="row"><Checkbox id="review-tex-flow" checked={acceptedTexFlow===texFlowKey} onCheckedChange={v=>{setAcceptedTexFlow(v===true?texFlowKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-flow">Preserve authored TeX columns and page breaks</FieldLabel></div><FieldDescription>Exact literal top-aligned columns and page boundaries with independently verified root membership, paper and physical margins. {texFlow.some(segment=>segment.mode==="columns"&&segment.rightEndInsetPt)?<>Included-file spacing preserves the source right-column inset without narrowing either column. </>:null}Unsupported or overflowing layout uses ordinary editable flow.</FieldDescription></Field>}
      {!!texInlineProposals.length&&<Field><div className="row"><Checkbox id="review-tex-inline" checked={useTexInline} onCheckedChange={v=>{setAcceptedTexInline(v===true?texInlineKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-inline">Preserve authored inline headings ({texInlineProposals.length})</FieldLabel></div><FieldDescription>Exact literal source heading continues the preceding paragraph in the same reviewed region. The heading retains its own editable section and typography; text wraps naturally.</FieldDescription></Field>}
      {texProposal?.date&&<Field><div className="row"><Checkbox id="review-tex-date" checked={useTexDate} onCheckedChange={v=>{setAcceptedTexDate(v===true?texKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-date">Use verified TeX date typography: {texProposal.date.font} · {texProposal.date.size} pt{texProposal.date.italic?" · italic":""}</FieldLabel></div><FieldDescription>Every separately staged date uses the same literal source font and size.</FieldDescription></Field>}
      {!!texProposal?.gaps.length&&<Field><div className="row"><Checkbox id="review-tex-gaps" disabled={!useTexType} checked={useTexGaps} onCheckedChange={v=>{setAcceptedTexGaps(v===true?texKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-gaps">Use declared TeX list spacing ({texProposal.gaps.length} gaps)</FieldLabel></div><FieldDescription>Only literal fixed gaps between independently verified adjacent editable rows. Requires reviewed source typography.</FieldDescription></Field>}
      {sides&&<Field><div className="row"><Checkbox id="review-source-sides" checked={acceptedSides===sidesKey} onCheckedChange={v=>{setAcceptedSides(v===true?sidesKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-sides">Use verified source side insets: {sides.leftMm} / {sides.rightMm} mm</FieldLabel></div><FieldDescription>Repeated left edge and independently reviewed aligned date cells support these physical margins. Overrides the single observed-left choice when accepted.</FieldDescription></Field>}
      {spacingKey&&<Field><FieldLabel>Source spacing review</FieldLabel><FieldDescription>Measure the editable candidate against independently verified source baselines. Only positive bounded gaps and a measured top inset are proposed.</FieldDescription><Button variant="outline" disabled={spacingPending||busy} onClick={()=>void reviewSourceSpacing()}>{spacingPending?"Measuring source spacing…":"Review measured source spacing"}</Button>{spacing&&(spacing.gaps.length||spacing.top||spacing.compact?<><TransferSummary items={[...(spacing.compact?[{label:"Compact first display rows",value:"Verified line heights "+spacing.compact.firstLineHeight+" / "+spacing.compact.secondLineHeight+"; measured nonoverlapping ink"}]:[]),...spacing.gaps.map(p=>({label:p.blockId,value:p.sourcePitch.toFixed(2)+" pt source · "+p.candidatePitch.toFixed(2)+" pt candidate · "+p.spaceBefore.toFixed(2)+" pt gap"})),...(spacing.top?[{label:"Top inset",value:spacing.top.marginTopMm+" mm"}]:[])]}/>{(!!spacing.gaps.length||!!spacing.compact)&&<div className="row"><Checkbox id="review-source-gaps" checked={spacing.accepted} onCheckedChange={v=>{setSpacingReview({...spacing,accepted:v===true,topAccepted:spacing.compact&&v!==true?false:spacing.topAccepted});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-gaps">Use reviewed source spacing ({spacing.gaps.length} gaps{spacing.compact?" + compact leading":""})</FieldLabel></div>}{spacing.top&&<div className="row"><Checkbox id="review-source-top" disabled={!!spacing.compact&&!spacing.accepted} checked={spacing.topAccepted} onCheckedChange={v=>{setSpacingReview({...spacing,topAccepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-top">Use measured source top inset: {spacing.top.marginTopMm} mm</FieldLabel></div>}</>:<FieldDescription>No adjacent rows met the measured spacing safeguards.</FieldDescription>)}</Field>}
      {nativeMixedKey&&<Field><FieldLabel>Word mixed source baseline review</FieldLabel><FieldDescription>Verify the source baseline pitch of mixed historical text against its adjacent source rows. Word uses this only with exact reviewed historical font embedding.</FieldDescription><Button variant="outline" disabled={nativeMixedPending||busy} onClick={()=>void reviewNativeMixed()}>{nativeMixedPending?"Verifying mixed source baseline…":"Review native Word mixed baselines"}</Button>{nativeMixed&&(nativeMixed.witness?<div className="row"><Checkbox id="review-native-mixed" checked={nativeMixed.accepted} onCheckedChange={v=>{setNativeMixedReview({...nativeMixed,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-mixed">Use verified native Word mixed baselines ({nativeMixed.witness.rows.length} rows){nativeMixed.witness.rows.some(r=>r.exitDateBasis==="explicit-adopted-date")?" · includes selected date face (source date font version unverified)":""}</FieldLabel></div>:<FieldDescription>No mixed source rows met the native adjacent baseline safeguards.</FieldDescription>)}</Field>}
      {styledBlankKey&&<Field><FieldLabel>Word marked PDF lexical review</FieldLabel><FieldDescription>Compare the exact independently measured source word positions and existing literal spaces on a complete source line. Native Word may adjust verified editable blank advances without moving links or underlines, or forcing a wrap.</FieldDescription><Button variant="outline" disabled={styledBlankPending||busy} onClick={()=>void reviewStyledBlanks()}>{styledBlankPending?"Verifying marked PDF blanks…":"Review native Word marked PDF blanks"}</Button>{styledBlank&&(styledBlank.witness?<div className="row"><Checkbox id="review-native-styled-blanks" checked={styledBlank.accepted} onCheckedChange={v=>{setStyledBlankReview({...styledBlank,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-styled-blanks">Use verified native Word marked PDF blanks ({styledBlank.witness.rows.length} rows)</FieldLabel></div>:<FieldDescription>No marked PDF rows met the native blank safeguards.</FieldDescription>)}</Field>}
      {adjacentKey&&<Field><FieldLabel>Word adjacent PDF row review</FieldLabel><FieldDescription>Compare independently measured source rows with the exact editor line counts. Word may use bounded positive paragraph-gap rounding without forcing wrapping or changing fonts.</FieldDescription><Button variant="outline" disabled={adjacentPending||busy} onClick={()=>void reviewNativeAdjacent()}>{adjacentPending?"Verifying adjacent PDF rows…":"Review native Word adjacent PDF rows"}</Button>{adjacent&&(adjacent.witness?<div className="row"><Checkbox id="review-native-pdf-adjacent" checked={adjacent.accepted} onCheckedChange={v=>{setAdjacentReview({...adjacent,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-pdf-adjacent">Use verified native Word adjacent PDF rows ({adjacent.witness.pairs.length} intervals)</FieldLabel></div>:<FieldDescription>No adjacent PDF rows met the native interval safeguards.</FieldDescription>)}</Field>}
      {regionNativeKey&&<Field><FieldLabel>Word authored interval review</FieldLabel><FieldDescription>Review literal authored paragraph intervals and actual loaded editor geometry, including supported shaded left-panel intervals and a right-column entry, and on separate pages. Native Word may preserve proportional pitch and bounded positive gaps without fixing text wraps. A verified open ordinary prefix may use the exact adopted font’s natural advances with bounded editable half-point rounding compensation; no source wrap is inferred.</FieldDescription><Button variant="outline" disabled={regionNativePending||busy} onClick={()=>void reviewNativeRegion()}>{regionNativePending?"Verifying authored intervals…":"Review native Word authored intervals"}</Button>{regionNative&&(regionNative.witness?<div className="row"><Checkbox id="review-native-authored-regions" checked={regionNative.accepted} onCheckedChange={v=>{setRegionNativeReview({...regionNative,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-authored-regions">Use verified native Word authored intervals ({regionNative.witness.groups.reduce((n,g)=>n+g.rows.length+(g.terminalMarked||g.terminalEntry?1:0),0)+(regionNative.witness.rightEntries?.length??0)+(regionNative.witness.rightEntries?.filter(e=>e.exit).length??0)} rows{regionNative.witness.groups.some(g=>g.region==="left")?"; includes shaded left panel":""}{regionNative.witness.rightEntries?.some(e=>e.exit)?"; includes cumulative mixed-to-role interval":""}{regionNative.witness.groups.some(g=>g.terminalMarked)?"; includes source-modeled marked terminal":""}{regionNative.witness.groups.some(g=>g.terminalEntry)?"; includes terminal first-baseline":""}{regionNative.witness.groups.some(g=>g.terminalEntry?.naturalPrefix)?"; includes open ordinary prefix natural advances":""})</FieldLabel></div>:<FieldDescription>No authored intervals met the native region safeguards.</FieldDescription>)}</Field>}
      {nativePitchKey&&<Field><FieldLabel>Word source line pitch review</FieldLabel><FieldDescription>Compare independently measured PDF line counts and baselines with the exact editable preview. Word may use bounded proportional pitch rounding with exact historical font embedding; line wrapping remains editable and receiving applications may differ.</FieldDescription><Button variant="outline" disabled={nativePitchPending||busy} onClick={()=>void reviewNativePitch()}>{nativePitchPending?"Verifying source line pitch…":"Review native Word line pitch"}</Button>{nativePitch&&(nativePitch.witness?<div className="row"><Checkbox id="review-native-pitch" checked={nativePitch.accepted} onCheckedChange={v=>{setNativePitchReview({...nativePitch,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-pitch">Use verified native Word line pitch ({nativePitch.witness.groups.reduce((n,g)=>n+g.rows.length,0)} rows)</FieldLabel></div>:<FieldDescription>No PDF source line groups met the native pitch safeguards.</FieldDescription>)}</Field>}
      {nativeAdvanceKey&&<Field><FieldLabel>{nativeAdvanceKind==="adopted"?"Word adopted font metrics":"Word source lexical advances"}</FieldLabel><FieldDescription>{nativeAdvanceKind==="adopted"?"Review the chosen exact licensed font’s natural advances and, where proved, the literal TeX first-pass glue model for Word. A separate option can use marked source-derived spaces in the fixed-paper preview and PDF when actual loaded geometry verifies them. This does not establish the original TeX font version. Text, marks, fonts and LaTeX source remain unchanged.":"Review exact source natural-word advances for editable Word's half-point rounding. A separate option also verifies loaded browser word advances against source positions. Source text, fonts and LaTeX stay unchanged."}</FieldDescription><Button variant="outline" disabled={nativeAdvancePending||busy} onClick={()=>void reviewNativeAdvances()}>{nativeAdvancePending?"Verifying native advances…":nativeAdvanceKind==="adopted"?"Review native Word adopted font metrics":"Review native Word lexical advances"}</Button>{nativeAdvance&&(nativeAdvance.witness?<div className="row"><Checkbox id="review-native-advances" checked={nativeAdvance.accepted} onCheckedChange={v=>{setNativeAdvanceReview({...nativeAdvance,accepted:v===true,previewAccepted:v===true&&nativeAdvance.previewAccepted});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-advances">{nativeAdvanceKind==="adopted"?"Use verified native Word adopted font metrics":"Use verified native Word lexical advances"} ({nativeAdvance.witness.rows.length+(nativeAdvance.witness.titleRows?.length??0)+(nativeAdvance.witness.texGlue?.rows.length??0)+(nativeAdvance.witness.texMarkedGlue?.rows.length??0)+(nativeAdvance.witness.texLinkedBullets?.length??0)} rows{nativeAdvance.witness.texGlue?"; "+nativeAdvance.witness.texGlue.rows.length+" adopted literal TeX glue":""}{nativeAdvance.witness.texMarkedGlue?"; "+nativeAdvance.witness.texMarkedGlue.rows.length+" adopted marked TeX glue":""})</FieldLabel></div>:<FieldDescription>{nativeAdvanceKind==="adopted"?"No adopted font rows met the native advance safeguards.":"No source lexical rows met the native advance safeguards."}</FieldDescription>)}{nativeAdvance?.accepted&&(nativeAdvance.witness?.texMarkedGlue?.preview||nativeAdvance.witness?.texSentenceGaps||nativeAdvance.witness?.rows.some(r=>r.plainRaggedWidthPt!==undefined))&&<><div className="row"><Checkbox id="review-marked-preview" checked={nativeAdvance.previewAccepted===true} onCheckedChange={v=>{setNativeAdvanceReview({...nativeAdvance,previewAccepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-marked-preview">{nativeAdvance.witness?.texMarkedGlue?.preview?(nativeAdvance.witness?.texSentenceGaps?"Use source-modeled marked, plain and sentence spacing in preview and PDF":"Use source-modeled marked spacing in preview and PDF"):"Use source-modeled plain and sentence spacing in preview and PDF"}</FieldLabel></div><FieldDescription>The exact selected font and literal TeX model must agree with the loaded paper preview, including verified one-line titles and linked items. Eligible verified plain rows use real selectable vector text in the live paper layout; selecting and editing blocks works normally. Separate date cells, links and styling remain unchanged. Unsupported layouts retain ordinary spacing and text. This does not change text, marks or the native Word proof.</FieldDescription></>}{nativeAdvance?.accepted&&nativeAdvance.witness?.basis===undefined&&!!nativeAdvance.witness?.rows.length&&layoutDesign?.flowPlan?.some(s=>s.mode==="single")&&<><div className="row"><Checkbox id="review-source-lexical-preview" checked={nativeAdvance.previewAccepted===true} onCheckedChange={v=>{setNativeAdvanceReview({...nativeAdvance,previewAccepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-lexical-preview">Use verified source lexical spacing in preview and PDF</FieldLabel></div><FieldDescription>Restore independently measured source word origins with small positive literal blank advances only where the exact loaded font and ordinary line membership verify them. Unsupported rows keep ordinary rendering.</FieldDescription></>}</Field>}
      {nativeAnchorKey&&<Field><FieldLabel>Word display baseline review</FieldLabel><FieldDescription>Verify source title and subtitle baselines, and complete literal authored flow or adjacent contact when independently corroborated, for editable Word; the current preview, PDF and LaTeX stay unchanged.</FieldDescription><Button variant="outline" disabled={nativeAnchorPending||busy} onClick={()=>void reviewNativeAnchor()}>{nativeAnchorPending?"Verifying source display…":"Review native Word display baselines"}</Button>{nativeAnchor&&(nativeAnchor.witness?<div className="row"><Checkbox id="review-native-anchor" checked={nativeAnchor.accepted} onCheckedChange={v=>{setNativeAnchorReview({...nativeAnchor,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-native-anchor">Use verified native Word display baselines</FieldLabel>{nativeAnchor.witness.authoredFlow&&<FieldDescription>Complete literal authored flow verified for {nativeAnchor.witness.authoredFlow.rows.length+2} rows. Uses the adopted pinned font metrics, not a claim about the original font bytes.</FieldDescription>}</div>:<FieldDescription>No source display rows met the native baseline safeguards.</FieldDescription>)}</Field>}
      {regionalKey&&<Field><FieldLabel>Regional source spacing</FieldLabel><FieldDescription>Measure each independently reviewed region on its actual editable page. Proposes bounded line spacing and nonnegative gaps only; never crops or shrinks text.</FieldDescription><Button variant="outline" disabled={regionalPending||busy} onClick={()=>void reviewRegionalSpacing()}>{regionalPending?"Measuring regional spacing…":"Review measured regional spacing"}</Button>{regional&&(regional.pitch.length||regional.gaps.length||regional.top.length||regional.panel.length||regional.display.length||regional.third.length?<><TransferSummary items={[{label:"Repeated verified line pitches",value:String(regional.pitch.length)},{label:"Measured adjacent gaps",value:String(regional.gaps.length)},{label:"Verified page top insets",value:String(regional.top.length)},{label:"Measured panel edges",value:String(regional.panel.length)},{label:"Verified first display boxes",value:String(regional.display.length)},{label:"Verified native lead baseline pitches",value:String(regional.third.length)}]}/><div className="row"><Checkbox id="review-regional-spacing" checked={regional.accepted} onCheckedChange={v=>{setRegionalReview({...regional,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-regional-spacing">Use reviewed regional spacing ({regional.pitch.length} pitches, {regional.gaps.length} gaps, {regional.top.length} page insets, {regional.panel.length} panel edges)</FieldLabel></div></>:<FieldDescription>No regional rows met the measured spacing safeguards.</FieldDescription>)}</Field>}
      {!!underlineProposals.length&&<Field><div className="row"><Checkbox id="review-plain-underlines" checked={acceptedUnderline===underlineKey} onCheckedChange={v=>{setAcceptedUnderline(v===true?underlineKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-plain-underlines">Use verified source underlines ({underlineProposals.length} text runs)</FieldLabel></div><FieldDescription>Only independently measured source strokes matching exact non-link glyph spans. Original text and links are unchanged.</FieldDescription></Field>}
      {!!markerProposals.length&&<Field><div className="row"><Checkbox id="review-source-marker" checked={acceptedMarker===markerKey} onCheckedChange={v=>{setAcceptedMarker(v===true?markerKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-marker">Use verified source bullet marker geometry ({markerProposals.length} items)</FieldLabel></div><FieldDescription>Exact separate marker and body glyph boxes, unchanged reviewed bullets and verified selected face/size in the same source region. Unsupported markers keep the existing list style.</FieldDescription></Field>}
      {!!justificationProposals.length&&<Field><div className="row"><Checkbox id="review-source-justification" checked={acceptedJustification===justificationKey} onCheckedChange={v=>{setAcceptedJustification(v===true?justificationKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-justification">Use verified source justification ({justificationProposals.length} paragraphs)</FieldLabel></div><FieldDescription>Independent exact word advances and repeated regional right edges support justification. No font resizing or forced wrapping.</FieldDescription></Field>}
      {!!pitchProposals.length&&<Field><div className="row"><Checkbox id="review-source-pitch" checked={acceptedPitch===pitchKey} onCheckedChange={v=>{setAcceptedPitch(v===true?pitchKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-pitch">Use reviewed source line pitch ({pitchProposals.length} paragraphs)</FieldLabel></div><FieldDescription>Verified source baselines of explicitly joined lines with the same measured bundled face and size. This does not force wrapping or page breaks.</FieldDescription></Field>}
      {dateFace&&<Field><div className="row"><Checkbox id="review-date-face" checked={acceptedDateFace===dateFaceKey} onCheckedChange={v=>{setAcceptedDateFace(v===true?dateFaceKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-date-face">{explicitHistoricalFamily===dateFace.font?"Use source date typography with explicitly selected font version: ":"Use verified source date typography: "}{dateFace.font} · {dateFace.size} pt{dateFace.italic?" · italic":""}{dateFace.color?" · "+dateFace.color:""}</FieldLabel></div><FieldDescription>Every attached date independently matches the same bundled regular face and source size. An explicitly selected historical version is not independently inferred from the date source. Date color is included only when every attached date has the same verified glyph ink. Mixed or edited dates keep the existing style.</FieldDescription></Field>}
      {texGeometryKey&&<Field><FieldLabel>Authored TeX spacing and rules</FieldLabel><FieldDescription>Measure relative, explicitly declared paragraph baseline spacing and literal section rules in the actual editable candidate. Preserve text size and natural wrapping.</FieldDescription><Button variant="outline" disabled={texGeometryPending||busy} onClick={()=>void reviewTexGeometry()}>{texGeometryPending?"Measuring authored TeX layout…":"Review measured authored TeX layout"}</Button>{texGeometry&&(texGeometry.pitch.length||texGeometry.gaps.length||texGeometry.dividers.length||texGeometry.itemize?.length||texGeometry.plan?<><TransferSummary items={[{label:"Compact verified display rows",value:String(texGeometry.pitch.length)},{label:"Measured normal-flow gaps",value:String(texGeometry.gaps.length)},{label:"Literal authored dividers",value:String(texGeometry.dividers.length)}]}/><div className="row"><Checkbox id="review-tex-measured-layout" checked={texGeometry.accepted} onCheckedChange={v=>{setTexGeometryReview({...texGeometry,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-tex-measured-layout">Use reviewed authored TeX layout ({texGeometry.gaps.length} gaps, {texGeometry.dividers.length} rules)</FieldLabel></div></>:<FieldDescription>No authored layout rows met the measured safeguards.</FieldDescription>)}</Field>}
      {trackingKey&&<Field><Button variant="outline" disabled={trackingPending||busy} onClick={()=>void reviewTracking()}>{trackingPending?"Measuring source letter spacing…":"Review measured source letter spacing"}</Button><FieldDescription>Use normal glyph spacing only when the verified loaded face's natural width matches the unchanged source. No font resizing or forced fit.</FieldDescription>{tracking&&(tracking.proposals.length?<div className="row"><Checkbox id="review-source-tracking" checked={tracking.accepted} onCheckedChange={v=>{setTrackingReview({...tracking,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-tracking">Use verified source letter spacing ({tracking.proposals.length} rows)</FieldLabel></div>:<FieldDescription>No headings met the measured letter spacing safeguards.</FieldDescription>)}</Field>}
      {wordSpaceKey&&<Field><Button variant="outline" disabled={wordSpacePending||busy} onClick={()=>void reviewWordSpaces()}>{wordSpacePending?"Measuring source word spacing…":"Review measured source word spacing"}</Button><FieldDescription>Keep independently measured source blanks at the original width, with the same loaded font and text. Linked spaces stay within the original hyperlink; Word keeps editable whitespace.</FieldDescription>{wordSpaces&&(wordSpaces.proposals.length||wordSpaces.joined.length?<><TransferSummary items={[...wordSpaces.proposals.map(p=>({label:"Verified source row",value:String(p.spaces.length)+" spaces"+(p.wordEvidence?" · "+p.wordEvidence.words+" independently measured words":"")})),...wordSpaces.joined.map(p=>({label:"Verified joined source lines",value:String(p.spaces.length)+" compressed spaces · "+p.sourceLines.length+" measured lines"}))]}/><div className="row"><Checkbox id="review-source-word-spacing" checked={wordSpaces.accepted} onCheckedChange={v=>{setWordSpaceReview({...wordSpaces,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-word-spacing">Use verified source word spacing ({wordSpaces.proposals.length} rows, {wordSpaces.joined.length} joined paragraphs)</FieldLabel></div></>:<><FieldDescription>No source rows met the measured word spacing safeguards.</FieldDescription><FieldDescription>{wordSpaces.measured} same-face rows measured; {wordSpaces.eligible} isolated rows and {wordSpaces.joinedEligible} joined paragraphs met source proof before remeasurement.</FieldDescription></>)}</Field>}
      {dividerProofs.length>0&&<Field><Button variant="ghost" disabled={dividerPending} onClick={reviewSourceDividers}>Review measured source dividers</Button><FieldDescription>Only full-width horizontal strokes tied to an unchanged source heading and selected insets. The candidate's linebox determines normal-flow spacing, not absolute PDF coordinates.</FieldDescription>
      {divider&&divider.proposals.length>0&&<div className="row"><Checkbox id="preserve-source-dividers" checked={divider.accepted} onCheckedChange={v=>{setDividerReview({...divider,accepted:v===true});setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-source-dividers">Use reviewed source dividers ({divider.proposals.length} rows)</FieldLabel></div>}
      {divider&&divider.proposals.length===0&&<FieldDescription>No source dividers met the measured spacing safeguards.</FieldDescription>}
      </Field>}
      {pdfSource&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Inspect local source geometry ({pdfSource.pages.length} pages)</Button></CollapsibleTrigger><CollapsibleContent>
        {pdfSource.pages.map(page=><TransferFinding severity="warning" title={"Source page "+page.page} key={page.page}>
          <TransferSummary items={[{label:"Page size",value:page.widthPt.toFixed(2)+" × "+page.heightPt.toFixed(2)+" pt"},{label:"Rows",value:String(page.rows.length)},{label:"Rotation",value:String(page.rotation)}]}/>
          {page.rows.map(row=><TransferSummary key={row.sourceId} items={[
            {label:"Source row",value:row.sourceId+" · "+sourceRowText(row.sourceId)},
            {label:"Bounds (pt)",value:row.bbox.map(v=>v.toFixed(2)).join(", ")},
            {label:"Size",value:row.measuredSizePt===undefined?"Unverified":row.measuredSizePt.toFixed(2)+" pt"},
            ...(pdfSource.visualEvidence?.rows[row.sourceId]??[]).map(item=>({label:"Observed run",value:item.text+" · "+(item.faceName??"font unverified")+" · "+(item.color??"color unverified")}))
          ]}/>)}
          {pdfSource.visualEvidence?.pages.find(p=>p.page===page.page)?.elements.map((element,i)=><TransferSummary key={i} items={[
            {label:"Source element",value:element.kind+(element.color?" · "+element.color:"")},{label:"Bounds (pt)",value:element.bbox.map(v=>v.toFixed(2)).join(", ")}
          ]}/>)}
        </TransferFinding>)}
        <FieldDescription>These bounded observations stay in this review and are not saved or sent to the server.</FieldDescription>
      </CollapsibleContent></Collapsible>}
      {pdfSource?.visualEvidence?.pages.map(page=><TransferFinding severity="warning" title="Detected source decorations" key={page.page}><TransferSummary items={[
       {label:"Page",value:String(page.page)},{label:"Rules",value:String(page.elements.filter(e=>e.kind==="rule").length)},{label:"Borders",value:String(page.elements.filter(e=>e.kind==="border").length)},{label:"Images",value:String(page.elements.filter(e=>e.kind==="image").length)},{label:"Other paths",value:String(page.elements.filter(e=>e.kind==="unsupported-path").length)},{label:"Impact",value:"Only independently reviewed full-width dividers can be reconstructed; other decorations/images remain local observations. "+(page.complete?"Detected element count is limited to supported operators.":"Visual metadata is incomplete; review the source directly.")}]} />
      </TransferFinding>)}
      {runSizeProposals.length>0&&<Field orientation="horizontal"><Checkbox id="preserve-import-run-sizes" checked={acceptedRunSize===runSizeKey} onCheckedChange={v=>{setAcceptedRunSize(v===true?runSizeKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-run-sizes">Use verified mixed source run sizes ({runSizeProposals.length} rows)</FieldLabel><FieldDescription>Exact same-baseline source glyph sizes remain on their original inline runs. The first verified visible run sets the editable paragraph base size; unsupported sizes and uncertain rows stay unchanged.</FieldDescription></Field>}
      {measured.length>0&&<Field orientation="horizontal"><Checkbox id="preserve-import-sizes" checked={preserveSizes} onCheckedChange={v=>{setPreserveSizes(v===true);setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-sizes">Use measured source text sizes ({measured.length} rows)</FieldLabel><FieldDescription>Only verified horizontal, uniform-size rows. Remaining font families, weights, colors and positions are not inferred.</FieldDescription></Field>}
      {observedInset!==undefined&&<Field>
        <div className="row"><Checkbox id="preserve-import-left-inset" checked={preserveInset} onCheckedChange={v=>{setPreserveInset(v===true);setAdjustInset(null);setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-left-inset">Use observed left text inset: {observedInset.toFixed(2)} mm</FieldLabel></div>
        <FieldDescription>Repeated left-aligned source rows suggest this inset. It is not verified margin metadata; top, right and bottom margins are unchanged. Compare the candidate and adjust if needed.</FieldDescription>
        {preserveInset&&<><FieldLabel htmlFor="adjust-import-left-inset">Left inset (mm)</FieldLabel><Input id="adjust-import-left-inset" type="number" min={edgeMarginMm.min} max={edgeMarginMm.max} step=".01" value={adjustInset??String(observedInset)} onChange={e=>{setAdjustInset(e.target.value);setAccept(false);setConfirmReplace(false);}}/>{!insetValid&&<small>Choose an inset from 0 to 60 mm.</small>}</>}
      </Field>}
      {candidate.design.paper && candidate.design.paper!==design.paper && <Field orientation="horizontal"><Checkbox id="preserve-import-paper" checked={preservePaper} onCheckedChange={v=>{setPreservePaper(v===true);clearTexReview();setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="preserve-import-paper">{candidate.paperBasis==="tex-declared"?"Use declared TeX paper: ":"Use detected source paper: "}{candidate.design.paper}</FieldLabel></Field>}
      {pdfSource?.warnings.map((warning,i)=>{
        const note=pdfSourceNotice(warning.page,warning.code);
        return <TransferFinding severity="warning" title="PDF source limitation" key={i}><TransferSummary items={[{label:"Source",value:note.location},{label:"Original",value:note.original},{label:"Proposed",value:note.proposed},{label:"Impact",value:note.impact}]}/></TransferFinding>
      })}
      {pdfSource&&<TransferFinding severity="warning" title="Editable PDF source review">Geometry and embedded font observations remain local. Review order and grouping, font substitution, images and decorations; the imported tree is editable, not a reproduction of page pixels.</TransferFinding>}
      </ImportReviewSection>
      <ImportReviewSection title="Content & order" detail={(reviewEvidence?.rows.length??0)+" rows"}>
      {reviewEvidence&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Review source grouping ({reviewEvidence.rows.length} rows)</Button></CollapsibleTrigger><CollapsibleContent><div className="transfer-row-list">{reviewEvidence.rows.map((row,i)=><div className="transfer-row-card" key={row.sourceId}><Field><FieldLabel className="transfer-row-card-label" htmlFor={"import-row-kind-"+i}>{row.runs.map(run=>run.text).join("").slice(0,90)}</FieldLabel><NativeSelect id={"import-row-kind-"+i} disabled={rowLocked(row.sourceId)} value={row.kind} onChange={e=>correct({kind:"row-kind",sourceId:row.sourceId,value:e.target.value as Evidence["rows"][number]["kind"]})}>{kinds.map(kind=><NativeSelectOption key={kind} value={kind}>{kind.replaceAll("-"," ")}</NativeSelectOption>)}</NativeSelect><div className="row"><Button variant="ghost" disabled={i===0||rowLocked(row.sourceId)} onClick={()=>correct({kind:"move-row",sourceId:row.sourceId,direction:-1})}>Move row up</Button><Button variant="ghost" disabled={i===reviewEvidence.rows.length-1||rowLocked(row.sourceId)} onClick={()=>correct({kind:"move-row",sourceId:row.sourceId,direction:1})}>Move row down</Button><Button variant="ghost" disabled={rowLocked(row.sourceId)} onClick={()=>correct({kind:"omit-row",sourceId:row.sourceId})}>Omit this source row</Button></div></Field></div>)}</div><Button variant="outline" onClick={revert}>Reset source corrections</Button></CollapsibleContent></Collapsible>}
      {!!regionGrouping.length&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Review source region grouping ({regionGrouping.length})</Button></CollapsibleTrigger><CollapsibleContent>{regionGrouping.length>1&&<Button type="button" variant="outline" onClick={reviewAllRegionGroups}>Apply all region groupings ({regionGrouping.length})</Button>}{regionGrouping.map(p=><TransferFinding severity="warning" key={p.sourceId} title="Measured source region grouping"><TransferSummary items={[{label:"Source",value:"Page "+p.page+" · "+p.sourceId},{label:"Text",value:sourceRowText(p.sourceId)},{label:"Basis",value:p.reason}]}/><Button variant="outline" onClick={()=>reviewRegionGroup(p)}>Use source region {p.kind}</Button></TransferFinding>)}</CollapsibleContent></Collapsible>}
      {regionPlan&&<Field><div className="row"><Checkbox id="review-source-region-flow" checked={acceptedRegion===regionKey} onCheckedChange={v=>{setAcceptedRegion(v===true?regionKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-region-flow">Use reviewed editable page regions</FieldLabel></div><FieldDescription>Original source order and complete editable root membership proved. Two-column sections use normal flow; if the candidate overflows, the editor uses ordinary pagination instead of cropping or squeezing content.</FieldDescription></Field>}
      {panelKey&&<Field><div className="row"><Checkbox id="review-source-panel" checked={acceptedPanel===panelKey} onCheckedChange={v=>{setAcceptedPanel(v===true?panelKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-source-panel">Use verified source region background ({sourcePanels.length} panels)</FieldLabel></div><FieldDescription>Exact opaque color, independently measured horizontal insets and source region membership. Content remains fully editable and naturally sized.</FieldDescription></Field>}
      {groupingProposals.length>0&&<Collapsible><CollapsibleTrigger asChild><Button variant="ghost">Review suggested PDF grouping ({groupingProposals.length})</Button></CollapsibleTrigger><CollapsibleContent>
        {groupingProposals.length>1&&<Button type="button" variant="outline" onClick={reviewAllGroups}>Apply all suggested groupings ({groupingProposals.length})</Button>}
        {groupingProposals.map(proposal=><TransferFinding severity="warning" title="Suggested editable grouping" key={proposal.sourceId}>
          <TransferSummary items={[{label:"Source",value:"Page "+proposal.page+" · "+proposal.sourceId},{label:"Original",value:sourceRowText(proposal.sourceId)},{label:"Proposed",value:proposal.kind},{label:"Impact",value:proposal.reason}]}/>
          <Button variant="outline" onClick={()=>reviewGroup(proposal)}>Use suggested {proposal.kind}</Button>
        </TransferFinding>)}
      </CollapsibleContent></Collapsible>}
      {(continuationProposals.length>0||continuations.length>0)&&<Collapsible><CollapsibleTrigger asChild>
        <Button variant="ghost">Review source line wraps ({continuationProposals.length} suggested · {continuations.length} joined)</Button>
        </CollapsibleTrigger><CollapsibleContent>
          {continuationProposals.length>1&&<Button type="button" variant="outline" onClick={reviewAllContinuations}>Join all suggested wraps ({continuationProposals.length})</Button>}
          {continuationProposals.map(pair=><TransferFinding severity="warning" title="Possible source continuation" key={continuationSourceIds(pair).join(":")}>
            <TransferSummary items={[{label:"Source",value:"Page "+pair.page+" · "+continuationSourceIds(pair).join(" + ")},{label:"First row",value:sourceRowText(pair.firstSourceId)},...continuationSourceIds(pair).slice(1).map((id,i)=>({label:"Next row "+(i+1),value:sourceRowText(id)})),{label:"Impact",value:"Join only these consecutive lines into one editable paragraph, preserving their text and link targets. Check the candidate before saving."}]}/>
            <Button variant="outline" onClick={()=>reviewContinuation(pair)}>Join source lines</Button>
          </TransferFinding>)}
          {continuations.map(pair=><TransferFinding severity="warning" title="Joined source continuation" key={continuationSourceIds(pair).join(":")}>
            <TransferSummary items={[{label:"Source",value:"Page "+pair.page+" · "+continuationSourceIds(pair).join(" + ")},{label:"First row",value:sourceRowText(pair.firstSourceId)},...continuationSourceIds(pair).slice(1).map((id,i)=>({label:"Next row "+(i+1),value:sourceRowText(id)})),{label:"Impact",value:"All original rows remain available locally. Restore before editing their grouping."}]}/>
            <Button variant="outline" onClick={()=>reviewContinuation(pair,true)}>Restore source lines</Button>
          </TransferFinding>)}
        </CollapsibleContent></Collapsible>}
      {detailProposals.length>1&&<Button type="button" variant="outline" onClick={reviewAllDetails}>Attach all right-side details ({detailProposals.length})</Button>}
      {detailProposals.map(pair=><TransferFinding severity="warning" title="Separate source right-side detail" key={pair.detailSourceId}><TransferSummary items={[{label:"Source",value:"Page "+pair.page+" · "+pair.labelSourceId+" + "+pair.detailSourceId},{label:"Label",value:sourceRowText(pair.labelSourceId)},{label:"Independent detail",value:pair.text},{label:"Impact",value:"Attach this independently measured same-line cell without treating it as a role date or changing its text."}]}/><Button variant="outline" onClick={()=>reviewDetailPair(pair)}>Attach right-aligned source detail {pair.text}</Button></TransferFinding>)}
      {detailPairs.map(pair=><TransferFinding severity="warning" title="Attached right-side detail" key={pair.detailSourceId}><TransferSummary items={[{label:"Source",value:"Page "+pair.page+" · "+pair.labelSourceId+" + "+pair.detailSourceId},{label:"Detail",value:pair.text},{label:"Impact",value:"Rendered in its original right-side position; restore before editing source grouping."}]}/><Button variant="outline" onClick={()=>reviewDetailPair(pair,true)}>Restore separate source detail {pair.text}</Button></TransferFinding>)}
      {!!detailStyleProposals.length&&<Field><div className="row"><Checkbox id="review-detail-style" checked={acceptedDetailStyle===detailStyleKey} onCheckedChange={v=>{setAcceptedDetailStyle(v===true?detailStyleKey:"");setAccept(false);setConfirmReplace(false);}}/><FieldLabel htmlFor="review-detail-style">Use verified source right-side typography ({detailStyleProposals.length} details)</FieldLabel></div><FieldDescription>Independent source face, size and color for each attached right-side detail, separate from the paragraph and role date.</FieldDescription></Field>}
      {dateProposals.length>1&&<Button type="button" variant="outline" onClick={reviewAllDates}>Attach all dates ({dateProposals.length})</Button>}
      {dateProposals.map(pair=><TransferFinding severity="warning" title="Separate source date" key={pair.dateSourceId}>
        <TransferSummary items={[{label:"Source",value:"Page "+pair.page+" · "+pair.roleSourceId+" + "+pair.dateSourceId},{label:"Role",value:reviewEvidence?.rows.find(r=>r.sourceId===pair.roleSourceId)?.runs.map(r=>r.text).join("")||""},{label:"Independent date",value:pair.text},{label:"Impact",value:"Attach the exact adjacent right-hand date to the classified role without changing either source value."}]}/>
        <Button variant="outline" onClick={()=>reviewDatePair(pair)}>Attach date {pair.text} to role</Button>
      </TransferFinding>)}
      {datePairs.map(pair=><TransferFinding severity="warning" title="Attached source date" key={pair.dateSourceId}>
        <TransferSummary items={[{label:"Source",value:"Page "+pair.page+" · "+pair.roleSourceId+" + "+pair.dateSourceId},{label:"Date",value:pair.text},{label:"Impact",value:"The independently extracted date is now rendered with its role. Restore its source row before editing the role grouping."}]}/>
        <Button variant="outline" onClick={()=>reviewDatePair(pair,true)}>Restore separate date {pair.text}</Button>
      </TransferFinding>)}
      {corrections.length>0&&<TransferFinding severity="warning" title="Explicit source grouping and omissions">
        {corrections.map(item=><TransferSummary key={item.location} items={[
          {label:"Source",value:item.location},{label:"Original",value:item.original},{label:"Proposed",value:item.proposed},
          {label:"Impact",value:"Changes the imported editable structure or reading order; source file remains unchanged."}
        ]}/>)}
      </TransferFinding>}
      {originalEvidence&&reviewEvidence&&findings.map(warning=>{
        const key=importWarningKey(warning),finding=reviewFinding(warning,originalEvidence,reviewEvidence,reviewFont,candidate.children);
        const row=reviewEvidence.rows.find(row=>row.sourceId===warning.sourceId);
        const run=warning.runIndex===undefined?undefined:row?.runs[warning.runIndex];
        return <TransferFinding severity="warning" title={warning.code.replaceAll("_"," ")} key={key}>
          <TransferSummary items={[{label:"Source",value:finding.location},{label:"Original",value:finding.before},{label:"Proposed",value:finding.after},{label:"Impact",value:finding.impact}]}/>
          {warning.code.startsWith("link_")&&run?.link&&warning.runIndex!==undefined&&<Field>
            <FieldLabel htmlFor={"import-url-"+key}>Verified source URL</FieldLabel><Input id={"import-url-"+key} value={linkInputs[key]??""} placeholder="Enter the confirmed target" maxLength={2048} onChange={e=>setLinkInputs(previous=>({...previous,[key]:e.target.value}))}/>
            <Button variant="outline" disabled={rowLocked(warning.sourceId)||!linkInputs[key]?.trim()} onClick={()=>correct({kind:"link",sourceId:warning.sourceId,runIndex:warning.runIndex!,value:linkInputs[key]})}>Use verified URL</Button>
            <Button variant="ghost" disabled={rowLocked(warning.sourceId)} onClick={()=>correct({kind:"link",sourceId:warning.sourceId,runIndex:warning.runIndex!,value:null})}>Omit hyperlink</Button>
          </Field>}
          {warning.code.startsWith("date_")&&row?.date&&<Field>
            <Button variant="outline" disabled={row.kind!=="role"||row.runs.map(run=>run.text).join("").includes(row.date.text)} onClick={()=>correct({kind:"date",sourceId:row.sourceId,value:"separate"})}>Confirm separate source date</Button>
            <Button variant="ghost" onClick={()=>correct({kind:"date",sourceId:row.sourceId,value:"omit"})}>Omit separate date</Button>
          </Field>}
          {warning.code.includes("group")||warning.code.includes("hierarchy")?<small>Correct the row grouping under Review source grouping.</small>:null}
        </TransferFinding>
      })}
      </ImportReviewSection>
      {replacement&&<Field><FieldLabel htmlFor="import-destination">Import destination</FieldLabel><NativeSelect id="import-destination" value={replace?"replace":"new"} onChange={e=>{setReplace(e.target.value==="replace");setConfirmReplace(false);setAccept(false);}}><NativeSelectOption value="new">New resume (recommended)</NativeSelectOption><NativeSelectOption value="replace" disabled={replacementUnavailable}>Replace {replacement.name} (revision {replacement.revision})</NativeSelectOption></NativeSelect>
      {replacementUnavailable&&<FieldDescription>Replacement is unavailable because the saved revision changed, is locked, or has unsaved edits. Reopen review before replacing it.</FieldDescription>}
      </Field>}
      {replace?<Field orientation="horizontal"><Checkbox id="confirm-import-replace" checked={confirmReplace} onCheckedChange={v=>setConfirmReplace(v===true)}/><FieldLabel htmlFor="confirm-import-replace">I confirm replacing the saved resume content and design, including removal of its current portrait. Published revisions are unchanged.</FieldLabel></Field>:<Field><FieldLabel htmlFor="import-resume-name">Resume name</FieldLabel><Input id="import-resume-name" value={name} maxLength={150} onChange={e=>setName(e.target.value)}/></Field>}

      {requiresReview&&<Field orientation="horizontal"><Checkbox id="accept-import-warnings" aria-label="I reviewed the original values, proposed changes and remaining limitations" checked={accept} onCheckedChange={v=>setAccept(v===true)}/><FieldLabel htmlFor="accept-import-warnings">I reviewed changes and limitations</FieldLabel></Field>}
      <Collapsible className="import-draft-options"><CollapsibleTrigger asChild><Button variant="ghost" className="import-draft-options-trigger">Draft settings & actions</Button></CollapsibleTrigger><CollapsibleContent className="import-review-section-content">
      <TransferSummary items={[{label:"Destination",value:replace&&replacement?replacement.name+" · Replace revision "+replacement.revision:folderName+(guest?" · New guest draft":" · New private resume")},{label:"Sections",value:String(counts.sections)},{label:"Total blocks",value:String(counts.blocks)}]}/>
      {autoPdf&&<TransferFinding severity="warning" title="Auto-detected structure & styling">
        <TransferSummary items={[
          ...(autoPdf.summary.paper?[{label:"Paper",value:autoPdf.summary.paper}]:[]),
          ...(autoPdf.summary.bodyFont?[{label:"Fonts",value:autoPdf.summary.bodyFont+(autoPdf.summary.emphasisFont?" + "+autoPdf.summary.emphasisFont:"")}]:[]),
          {label:"Structure",value:`${autoPdf.summary.sections} sections · ${autoPdf.summary.employers} employers · ${autoPdf.summary.roles} roles · ${autoPdf.summary.bullets} bullets`},
          {label:"Details",value:`${autoPdf.summary.continuations} joined wraps · ${autoPdf.summary.dates} dates · ${autoPdf.summary.details} right details · ${autoPdf.summary.keyValues} aligned rows · ${autoPdf.summary.dividers} rules`},
          ...(autoPdf.summary.linkColor||autoPdf.summary.borderlessLinks?[{label:"Links",value:[autoPdf.summary.linkColor,autoPdf.summary.borderlessLinks?"no underline":""].filter(Boolean).join(" · ")}]:[]),
        ]}/>
        <Button variant="outline" type="button" onClick={()=>{setAutoPdf(null);setAccept(false);setConfirmReplace(false);}}>Reset to raw rows for manual review</Button>
      </TransferFinding>}
      {(pdfSource||texSource)&&<div className="transfer-quick-bar">
        <div className="transfer-quick-bar-copy">
          <strong>Quick review</strong>
          <small>Apply every verified grouping, date, line wrap, styling, and spacing proposal at once. You still confirm before saving.</small>
        </div>
        <div className="transfer-quick-bar-actions">
          <Button type="button" variant="default" disabled={busy||applyingAll||!hasDetectedProposals} onClick={applyAllDetected}>{applyingAll?<><Spinner/>Applying detected…</>:"Apply all detected"}</Button>
          <Button type="button" variant="outline" disabled={busy||applyingAll} onClick={revert}>Reset all</Button>
        </div>
      </div>}
      </CollapsibleContent></Collapsible>
    </div>}
  </TransferDialog>;
}
