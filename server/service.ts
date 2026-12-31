import { applyDraftBatch, draftBatchSchema } from "../packages/workspace/draft-batch.ts";
import { factContent } from "../web/knowledge-content.ts";
import { applicableEditableFlowPlan, flowLimits, validateFirstDisplayBox, validateThirdLeadBaseline,validateNativeDisplayBaselines,applicableNativeDisplayBaselines,validateNativeAdvanceWitnesses,applicableNativeAdvanceWitnesses,sourceLexicalPreviewWitness,validateNativeMixedBaselines,applicableNativeMixedBaselines,validateNativePitchWitness,applicableNativePitchWitness,validateNativeAuthoredRegions,applicableNativeAuthoredRegions,validateNativePdfAdjacent,applicableNativePdfAdjacent,validateNativeStyledBlanks,applicableNativeStyledBlanks } from "../packages/domain/flow-layout.ts";
import { assertResumeEdit, assertResumeWritable, resumeLockModes } from "../packages/domain/resume-lock.ts";
import { importEvidence, stageImport } from "./import-evidence.ts";
import { semanticTypographySchema } from "../packages/domain/date-typography-schema.ts";
import { edgeMarginMm, nameSizePt } from "../packages/domain/page-design.ts";
import { encodeResumeDocx, inspectResumeDocx, inspectWordHistoricalRequirements, prepareWordHistoricalEmbedding,prepareWordNativeAdvances,hasWordNativeAdvances,type WordDocxOptions } from "../packages/word/export.ts";
import { latex, latexZip, importTemplate } from "../packages/latex/index.ts";
import { loadPortableFonts, requestedPortableFamilies, maxPortableFontProjectBytes, type PortableFontFetcher } from "../packages/latex/portable-fonts.ts";
import { z } from "zod";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import { blockEdit, childrenSchema, expandedTreeBudgetIssue, id, projectVisibleNodes, resumeFont, verifyTree } from "./resume-contract.ts";
import { discoverFonts, fontCatalogFields } from "./font-discovery.ts";
import { skillRegistry } from "../skills/registry.ts";
import {
  createDraft,
  forkDraft,
  selectNode,
  proposePatch,
  acceptPatch,
  compareDrafts,
  mergeDrafts,
} from "../packages/domain/index.ts";
import {
  canonicalEdgeId,
  classifyClaimCategory,
  deriveDraftChildrenFromFacts,
  draftReferencesFact,
  extractClaimMetadata,
  extractFactsFromDraft,
  factBacklinks,
  graphSummary,
  groundClaimOrRecreate,
  groundDraftClaims,
  matchClaimToFacts,
  mergeFactsInWorkspace,
  normalizeNodeGrounding,
  removeFactReferences,
  validateKnowledgeEdge,
} from "../packages/knowledge/index.ts";
import type { FactLink } from "../packages/knowledge/types.ts";
import { searchKnowledgeIndex, syncKnowledgeIndex } from "./knowledge-index.ts";
import { classifyClaimWithOptionalAi, type KnowledgeAiEnv } from "./knowledge-ai.ts";
import {
  parseReference,
  blockReference,
} from "../packages/domain/reference.ts";
import {
  layouts,
  layoutIds,

} from "../packages/templates/index.ts";
import { seed, deployedLayoutPresets as layoutPresets } from "./seed.ts";
import type { StoredDraft, Workspace, WorkspaceFact } from "./seed.ts";
import { isRecord } from "./contracts.ts";
import { maxPublishedPdfBase64, publishedPdfBytes } from "./published-pdf.ts";
import type { ResumeDatabase, SqlValue } from "./contracts.ts";
const name = z.string().trim().min(1).max(150),
  revision = z.number().int().positive();
const flowRoots=z.array(id).max(flowLimits.roots);
const flowPad=z.number().min(0).max(flowLimits.maxPanelPaddingPt);
const editableFlowPanelSchema=z.strictObject({color:z.string().regex(/^#[0-9a-f]{6}$/i),
  startPt:z.number().min(0).max(flowLimits.maxPanelStartPt).optional(),paddingPt:z.tuple([flowPad,flowPad,flowPad,flowPad]).refine(p=>p[1]+p[3]<=flowLimits.maxPanelHorizontalPaddingPt)});
const flowTopInset=z.number().min(flowLimits.minTopInsetMm).max(flowLimits.maxTopInsetMm).optional();
const displayBoxSchema=z.strictObject({firstId:id,nextId:id,firstSha256:z.string().regex(/^[a-f0-9]{64}$/),nextSha256:z.string().regex(/^[a-f0-9]{64}$/),geometrySha256:z.string().regex(/^[a-f0-9]{64}$/),normalHeightPt:z.number(),heightPt:z.number(),baseTopInsetMm:z.number(),compensatedTopInsetMm:z.number(),sourceFirstBaselinePt:z.number(),sourceNextBaselinePt:z.number()}).refine(validateFirstDisplayBox);
const thirdLeadSchema=z.strictObject({previousId:id,nextId:id,previousSha256:z.string().regex(/^[a-f0-9]{64}$/),nextSha256:z.string().regex(/^[a-f0-9]{64}$/),geometrySha256:z.string().regex(/^[a-f0-9]{64}$/),sourcePreviousBaselinePt:z.number(),sourceNextBaselinePt:z.number(),ordinaryGapPt:z.number()}).refine(validateThirdLeadBaseline);
const editableFlowPlanSchema=z.array(z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("single"),blocks:flowRoots.min(1),newPage:z.boolean(),topInsetMm:flowTopInset}),
  z.strictObject({mode:z.literal("columns"),lead:flowRoots,left:flowRoots.min(1),right:flowRoots.min(1),
    leftFraction:z.number().min(flowLimits.minFraction).max(flowLimits.maxFraction),
    gutterPt:z.number().min(flowLimits.minGutterPt).max(flowLimits.maxGutterPt),
    rightEndInsetPt:z.number().min(0).max(flowLimits.maxRightEndInsetPt).optional(),
    readingOrder:z.enum(["left-first","right-first"]),newPage:z.boolean(),leftPanel:editableFlowPanelSchema.optional(),topInsetMm:flowTopInset,firstDisplayBox:displayBoxSchema.optional(),thirdLeadBaseline:thirdLeadSchema.optional()}),
])).min(1).max(flowLimits.segments);
const nativeDisplaySchema=z.strictObject({authoredFlow:z.strictObject({basis:z.literal("literal-tex-flow"),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),lineCount:z.number(),sourcePitchPt:z.number(),basis:z.enum(["literal-paragraph","literal-section-entry","literal-section-exit","literal-list-section-entry","literal-list-role-entry","literal-role-list-entry","literal-paragraph-list-entry","literal-list-paragraph-entry","literal-item-gap"]),sourceLineHeight:z.number().optional()})).max(128)}).optional(),third:z.strictObject({blockId:id,followingId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),followingSha256:z.string().regex(/^[a-f0-9]{64}$/),sourceBaselinePt:z.number(),sourceFollowingBaselinePt:z.number()}).optional(),firstId:id,nextId:id,firstSha256:z.string().regex(/^[a-f0-9]{64}$/),nextSha256:z.string().regex(/^[a-f0-9]{64}$/),documentSha256:z.string().regex(/^[a-f0-9]{64}$/),paper:z.enum(["A4","Letter"]),baseTopInsetMm:z.number(),sourceFirstBaselinePt:z.number(),sourceNextBaselinePt:z.number()}).refine(validateNativeDisplayBaselines);
const nativeAdvanceSchema=z.strictObject({texPlainPreview:z.literal(true).optional(),texLinkedBullets:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,weight:z.literal(400),italic:z.literal(false),sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),widthPt:z.number()})).min(1).max(4).optional(),texSentenceGaps:z.strictObject({model:z.literal("luaotfload-article-sentence-gap-v1"),preview:z.literal(true).optional(),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),widthPt:z.number(),offsets:z.array(z.number()).min(1).max(4)})).min(1).max(4)}).optional(),sourcePreview:z.literal(true).optional(),titleRows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,weight:z.literal(700),italic:z.literal(false),sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),tailWidthPt:z.number(),tokens:z.array(z.strictObject({start:z.number(),end:z.number(),sourceWidthPt:z.number(),sourceAdvancePt:z.number()})).max(24)})).min(1).max(12).optional(),texMarkedGlue:z.strictObject({model:z.literal("luaotfload-article-ragged-marked-v1"),preview:z.literal(true).optional(),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,weight:z.literal(400),italic:z.literal(false),sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),widthPt:z.number()})).min(1).max(4)}).optional(),texGlue:z.strictObject({model:z.literal("luaotfload-article-firstpass-v1"),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,weight:z.literal(400),italic:z.literal(false),sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),widthPt:z.number()})).min(1).max(4)}).optional(),basis:z.literal("reviewed-adopted-font").optional(),documentSha256:z.string().regex(/^[a-f0-9]{64}$/),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,weight:z.union([z.literal(400),z.literal(700)]),italic:z.boolean(),sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),adoptedListWidthPt:z.number().optional(),plainRaggedWidthPt:z.number().optional(),tokens:z.array(z.strictObject({start:z.number(),end:z.number(),sourceWidthPt:z.number(),sourceAdvancePt:z.number()})).max(128)})).max(16)}).refine(validateNativeAdvanceWitnesses);
const nativeMixedSchema=z.strictObject({documentSha256:z.string().regex(/^[a-f0-9]{64}$/),rows:z.array(z.strictObject({previousId:id,blockId:id,nextId:id,previousSha256:z.string().regex(/^[a-f0-9]{64}$/),blockSha256:z.string().regex(/^[a-f0-9]{64}$/),nextSha256:z.string().regex(/^[a-f0-9]{64}$/),previousLines:z.number(),sourcePreviousPitchPt:z.number(),sourceNextPitchPt:z.number(),previousJustified:z.literal(true).optional(),entry:z.strictObject({headingId:id,headingSha256:z.string().regex(/^[a-f0-9]{64}$/),sourcePitchPt:z.number()}).optional(),exit:z.literal(true).optional(),exitDateBasis:z.literal("explicit-adopted-date").optional()})).max(8)}).refine(validateNativeMixedBaselines);
const nativePitchSchema=z.strictObject({basis:z.literal("verified-pdf-source-lines"),documentSha256:z.string().regex(/^[a-f0-9]{64}$/),groups:z.array(z.strictObject({segment:z.number(),region:z.enum(["left","right","main"]),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),sourceLines:z.number(),previewLines:z.number(),sourcePitchPt:z.number(),sourceFirstBaselinePt:z.number(),sourceLastBaselinePt:z.number(),sourceLexicalSha256:z.string().regex(/^[a-f0-9]{64}$/).optional()})).max(32)})).max(24)}).refine(validateNativePitchWitness);
const nativeAuthoredRegionsSchema=z.strictObject({basis:z.literal("literal-tex-region"),rightEntries:z.array(z.strictObject({segment:z.number(),headingId:id,headingSha256:z.string().regex(/^[a-f0-9]{64}$/),bodyId:id,bodySha256:z.string().regex(/^[a-f0-9]{64}$/),inlineId:id,inlineSha256:z.string().regex(/^[a-f0-9]{64}$/),sourcePitchPt:z.number(),bodyLines:z.number(),exit:z.strictObject({roleId:id,roleSha256:z.string().regex(/^[a-f0-9]{64}$/),sourcePitchPt:z.number()}).optional()})).min(1).max(8).optional(),documentSha256:z.string().regex(/^[a-f0-9]{64}$/),groups:z.array(z.strictObject({segment:z.number(),region:z.literal("left").optional(),anchorId:id,anchorSha256:z.string().regex(/^[a-f0-9]{64}$/),terminalEntry:z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),sourcePitchPt:z.number(),basis:z.literal("literal-section-exit"),sourceLineHeight:z.number(),naturalPrefix:z.strictObject({end:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/)}).optional()}).optional(),terminalMarked:z.strictObject({previewLineCount:z.union([z.literal(2),z.literal(3)]),row:z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),lineCount:z.literal(2),sourcePitchPt:z.number(),basis:z.literal("literal-section-exit"),sourceLineHeight:z.number()})}).optional(),rows:z.array(z.strictObject({blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),lineCount:z.number(),sourcePitchPt:z.number(),basis:z.enum(["literal-paragraph","literal-section-entry","literal-section-exit","literal-list-section-entry","literal-list-role-entry","literal-role-list-entry","literal-paragraph-list-entry","literal-list-paragraph-entry","literal-item-gap"]),sourceLineHeight:z.number().optional()})).max(48)})).max(8)}).refine(validateNativeAuthoredRegions);
const nativePdfAdjacentRowSchema=z.strictObject({id,sha256:z.string().regex(/^[a-f0-9]{64}$/),sourceLines:z.number(),previewLines:z.number(),firstBaselinePt:z.number(),lastBaselinePt:z.number(),rightCellBasis:z.literal("explicit-adopted-face").optional()});
const nativePdfAdjacentSchema=z.strictObject({basis:z.literal("verified-pdf-adjacent-rows"),documentSha256:z.string().regex(/^[a-f0-9]{64}$/),pairs:z.array(z.strictObject({segment:z.number(),previous:nativePdfAdjacentRowSchema,next:nativePdfAdjacentRowSchema})).max(64)}).refine(validateNativePdfAdjacent);
const nativeStyledBlanksSchema=z.strictObject({basis:z.literal("verified-pdf-styled-blanks"),documentSha256:z.string().regex(/^[a-f0-9]{64}$/),rows:z.array(z.strictObject({kind:z.literal("linked-bullet").optional(),blockId:id,blockSha256:z.string().regex(/^[a-f0-9]{64}$/),font:resumeFont,sizePt:z.number(),assetSha256:z.string().regex(/^[a-f0-9]{64}$/),version:z.string(),words:z.array(z.strictObject({start:z.number(),end:z.number(),sourceWidthPt:z.number(),sourceLeftPt:z.number()})).max(80)})).max(8)}).refine(validateNativeStyledBlanks);
const style = z.object({
  nativeStyledBlanks:nativeStyledBlanksSchema.optional(),
  nativePdfAdjacent:nativePdfAdjacentSchema.optional(),
  nativeAuthoredRegions:nativeAuthoredRegionsSchema.optional(),
  nativeMixedBaselines:nativeMixedSchema.optional(),
  nativePitchWitness:nativePitchSchema.optional(),
  nativeAdvanceWitnesses:nativeAdvanceSchema.optional(),
  nativeDisplayBaselines:nativeDisplaySchema.optional(),
  flowPlan: editableFlowPlanSchema.optional(),
  layout: z.enum(layoutIds).optional(),
  font: resumeFont,
  size: z.number().min(8).max(20),
  gap: z.number().min(0).max(40),
  margin: z.number().min(6).max(35),
  marginTop: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginRight: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginBottom: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  marginLeft: z.number().min(edgeMarginMm.min).max(edgeMarginMm.max).optional(),
  nameSize: z.number().min(nameSizePt.min).max(nameSizePt.max).optional(),
  typography: semanticTypographySchema.optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  align: z.enum(["left", "center"]),
  paper: z.enum(["A4", "Letter"]),
});
// Physical page and semantic tokens are document-level, not node style.
const children = childrenSchema(style.omit({
  marginTop: true, marginRight: true, marginBottom: true, marginLeft: true, typography: true, flowPlan: true,nativeDisplayBaselines:true,nativeAdvanceWitnesses:true,nativeMixedBaselines:true,nativePitchWitness:true,nativeAuthoredRegions:true,nativePdfAdjacent:true,nativeStyledBlanks:true,
}));
const edit = { id: id.optional(), name },
  head = { id, revision };
type ToolScope = "read" | "write" | "publish" | "owner";
const schema = <Shape extends z.ZodRawShape>(description: string, fields: Shape, scope: ToolScope = "write") => ({
  description,
  inputSchema: z.strictObject(fields),
  scope,
});
export const catalog = {
  account_identity: schema("Return the current Resume AI account's stable owner ID and display label for account confirmation.", {}, "read"),
  font_catalog: schema(
    "Discover shared Google Fonts or inspect a specific family and static variant. Warnings describe catalog capability, not actual render output.",
    fontCatalogFields, "read",
  ),
  skill_registry: schema("Discover versioned, repo-backed Resume AI skills and their tool and scope requirements.", {}, "read"),
  import_stage: schema(
    "Stage an editable private-import candidate from caller-extracted evidence only. Does not open source files, execute instructions, read a workspace, or save. Warnings require review; never claim render fidelity from this result.",
    importEvidence, "read",
  ),
  draft_verify: schema(
    "Compare an expected complete tree against a stored private revision. Reports differences in hierarchy, order, text, links, or styling; never mutates the draft.",
    { ...head, expected: children }, "read",
  ),
  export_latex_zip: schema(
    "Export an exact owned resume revision as an editable offline LuaLaTeX ZIP. Exports do not save or publish. Optional includeFonts bundles only licensed pinned fonts referenced by the selected content.",
    { ...head, sectionIds: z.array(id).max(500).optional(), includeContact: z.boolean().optional(), includeLinks: z.boolean().optional(),
      includeImages: z.boolean().optional(), includeFonts: z.boolean().optional(), paper: z.enum(["A4", "Letter"]).optional(), filename: z.string().max(150).optional() },
    "read",
  ),
  export_docx: schema(
    "Export an exact owned revision as one editable Word document. Use preflightOnly first to review compatibility and font warnings. Portraits and exact reviewed historical font embedding require explicit opt-in. Never saves or publishes.",
    { ...head, sectionIds: z.array(id).max(500).optional(), includeContact: z.boolean().optional(), includeLinks: z.boolean().optional(),
      includeImages: z.boolean().optional(), paper: z.enum(["A4", "Letter"]).optional(), filename: z.string().max(150).optional(),
      preflightOnly: z.boolean().optional(), includeExactReviewedFonts: z.boolean().optional() }, "read",
  ),
  export_latex: schema(
    "Export a visible resume revision as LuaLaTeX.",
    head,
    "read",
  ),
  import_template: schema(
    "Read Resume AI LaTeX global design header.",
    { source: z.string().max(200000) },
    "read",
  ),
  workspace: schema(
    "List folders, resumes, knowledge, templates and pending requests.",
    {},
    "read",
  ),
  folder_save: schema("Create or rename a folder.", edit),
  draft_batch: schema(
    "Archive, restore, tag or untag AI, or delete up to 100 owned drafts atomically. Supply current revisions. Require explicit approval for deletion. Unpublish before deleting and unlock before any change. Archiving does not revoke publication.",
    draftBatchSchema.shape,
  ),
  draft_save: schema(
    "Create a private resume or save complete children. Preserve each parent, list, stable ID and richText runs on edits. Call knowledge_search or knowledge_match first and cite grounding[] links (or pass autoGround: true to auto-link matches and materialize unmatched claims as unverified candidate facts). Supply current revision. Use draft_verify to compare the stored result.",
    {
      ...edit,
      folderId: id,
      revision: revision.optional(),
      children,
      photo: z
        .string()
        .max(90000)
        .regex(/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/)
        .nullable()
        .optional(),
      design: style,
      autoGround: z.boolean().optional(),
    },
  ),
  draft_fork: schema("Fork a private resume from a specific revision.", {
    ...head,
    name,
  }),
  history: schema("Read previous revisions.", { id }, "read"),
  history_metadata: schema("Read authoritative save times for recent owned resume revisions. Missing timestamps indicate older snapshots with unknown save time.", { id }, "read"),
  published_snapshot: schema("Read the latest published snapshot within your own workspace, or null.", { id }, "read"),
  restore: schema("Restore a historical version as a new revision.", {
    ...head,
    fromRevision: revision,
  }),
  fact_save: schema("Create or correct a categorized knowledge block.", {
    id: id.optional(),
    category: name,
    text: z.string().trim().min(1).max(12000),
    content: children.refine(value => value.length === 1, "Provide one knowledge block.").optional(),
    status: z.enum(["verified", "unverified"]).optional(),
    sourceKind: z.enum(["manual", "import", "resume_extract", "auto_recreated", "mcp"]).optional(),
    confidence: z.number().min(0).max(100).optional(),
    tags: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    entities: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    locked: z.boolean().optional(),
  }),
  edge_save: schema("Create or update a typed edge between two distinct knowledge facts.", {
    id: id.optional(),
    from: id,
    to: id,
    type: name,
    weight: z.number().min(0).max(1).optional(),
    auto: z.boolean().optional(),
  }),
  edge_delete: schema("Delete an edge between knowledge facts.", { id }),
  fact_verify: schema("Update verification status, confidence, or lock on an existing knowledge fact.", {
    id,
    status: z.enum(["verified", "unverified"]),
    confidence: z.number().min(0).max(100).optional(),
    locked: z.boolean().optional(),
  }),
  fact_merge: schema("Merge a duplicate source fact into a target fact, remapping edges and draft grounding links.", {
    sourceId: id,
    targetId: id,
  }),
  knowledge_graph: schema("Return the private knowledge graph nodes, edges, backlinks per fact, and summary counts.", {
    category: z.string().trim().min(1).max(150).optional(),
    status: z.enum(["verified", "unverified"]).optional(),
  }, "read"),
  knowledge_search: schema("Search knowledge facts using weighted prefix token matching with optional category, status, tag, and entity filters.", {
    query: z.string().max(200).optional(),
    category: z.string().trim().min(1).max(150).optional(),
    status: z.enum(["verified", "unverified"]).optional(),
    tag: z.string().trim().min(1).max(80).optional(),
    entity: z.string().trim().min(1).max(80).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  }, "read"),
  knowledge_match: schema("Score existing knowledge facts for a resume claim and suggest category, tags, and entities before writing. Set useAi: true to opt into free Workers AI refinement when configured.", {
    text: z.string().trim().min(1).max(4000),
    sectionTitle: z.string().trim().max(150).optional(),
    nodeType: z.enum(["header", "section", "subtitle", "contact", "paragraph", "experience", "role", "list", "bullet", "entry"]).optional(),
    limit: z.number().int().min(1).max(20).optional(),
    useAi: z.boolean().optional(),
  }, "read"),
  resume_extract_facts: schema("Extract reusable categorized facts, typed relationships, and grounding links from a resume draft revision.", {
    id,
    revision: revision.optional(),
    markUnverified: z.boolean().optional(),
  }),
  resume_derive: schema("Create a new grounded private resume draft from selected knowledge fact IDs.", {
    folderId: id,
    name,
    factIds: z.array(id).min(1).max(100),
    baseDraftId: id.optional(),
    design: style.optional(),
  }),
  template_save: schema("Create or edit a template.", {
    ...edit,
    design: style,
  }),
  remove: schema(
    "Delete a private item. Revoke public links before deleting.",
    { collection: z.enum(["folders", "facts", "templates", "drafts"]), id },
  ),
  publish: schema(
    "Publish this exact revision and its generated PDF at /r/slug, or revoke with null. Require user approval.",
    {
      ...head,
      slug: z
        .string()
        .regex(/^[a-z0-9-]{1,60}$/)
        .nullable(),
      pdfBase64: z.string().max(maxPublishedPdfBase64).optional(),
    },
    "publish",
  ),
  block_id: schema(
    "Create a portable reference for a visible node, without sharing its text or creating a request.",
    { ...head, nodeId: id, state: z.enum(["draft", "published"]) },
    "read",
  ),
  block_get: schema(
    "Resolve a copied resume-ai:v1 block ID in your workspace. Read only the indicated visible subtree.",
    { reference: z.string().max(256) },
    "read",
  ),
  block_propose: schema(
    "Suggest text and optional richText runs using a copied block ID. Owner approves in History. Does not publish or change the draft. Pass autoGround: true to match or materialize unverified candidate facts for proposed claims.",
    {
      reference: z.string().max(256),
      instruction: z.string().trim().min(1).max(2000),
      edits: z
        .array(blockEdit)
        .min(1),
      autoGround: z.boolean().optional(),
    },
  ),
  send_ai: schema(
    "Queue a selection and instruction for the connected agent.",
    {
      ...head,
      nodeId: id,
      instruction: name.or(z.string().trim().min(1).max(2000)),
    },
  ),
  selection_list: schema(
    "Read pending selected blocks and instructions.",
    {},
    "read",
  ),
  selection_propose: schema(
    "Propose a text change within a pending selection. Owner must accept. Pass autoGround: true to match or materialize unverified candidate facts for proposed claims.",
    {
      requestId: id,
      edits: z
        .array(blockEdit)
        .min(1),
      autoGround: z.boolean().optional(),
    },
  ),
  review_ai: schema(
    "Owner reviews proposal in editor.",
    { requestId: id, accept: z.boolean() },
    "owner",
  ),
  resume_preview: schema(
    "Generate a private authenticated preview link for a revision.",
    { ...head },
    "read",
  ),
  draft_compare: schema(
    "Compare direct fork against its original draft.",
    { ...head, sourceId: id, sourceRevision: revision },
    "read",
  ),
  draft_merge: schema(
    "Merge selected changes from a direct fork. null means root order.",
    {
      ...head,
      sourceId: id,
      sourceRevision: revision,
      blockIds: z.array(id.nullable()),
    },
  ),
};
export function project(d: StoredDraft) {
  // Stale historical plans may refer to a now-hidden root. Never expose its
  // identifier through the public/selected projection or partially render it.
  const {flowPlan:_,nativeDisplayBaselines:__,nativeAdvanceWitnesses:___,nativeMixedBaselines:____,nativePitchWitness:_____,nativeAuthoredRegions:______,nativePdfAdjacent:_______,nativeStyledBlanks:________,...ordinary}=d.design;
  const applicable=applicableEditableFlowPlan(d),nativeAnchor=applicableNativeDisplayBaselines(d),nativeAdvance=applicableNativeAdvanceWitnesses(d),nativeMixed=applicableNativeMixedBaselines(d),nativePitch=applicableNativePitchWitness(d),nativeRegions=applicableNativeAuthoredRegions(d),nativePdfAdjacent=applicableNativePdfAdjacent(d),nativeStyledBlanks=applicableNativeStyledBlanks(d),design={...ordinary,...(applicable?{flowPlan:applicable}:{}),...(nativeAnchor?{nativeDisplayBaselines:nativeAnchor}:{}),...(nativeAdvance?{nativeAdvanceWitnesses:nativeAdvance}:{}),...(nativeMixed?{nativeMixedBaselines:nativeMixed}:{}),...(nativePitch?{nativePitchWitness:nativePitch}:{}),...(nativeRegions?{nativeAuthoredRegions:nativeRegions}:{}),...(nativePdfAdjacent?{nativePdfAdjacent}:{}),...(nativeStyledBlanks?{nativeStyledBlanks}:{})};
  return {
    id: d.id,
    revision: d.revision,
    design,
    ...(d.photo && d.design.layout !== undefined && layouts[d.design.layout]?.photo ? { photo: d.photo } : {}),
    children: projectVisibleNodes(d.children),
  };
}
/** Public HTML/PDF preview only needs the separately authorized marked
 * preview model, never ordinary Word-only source witnesses. Revalidate on
 * the actual visible projection to avoid exposing hidden-content hashes.
 * Owner/MCP projections retain their own reviewed evidence unchanged. */
export function projectPublic(d:StoredDraft){
  const visible=project({...d,children:projectVisibleNodes(d.children)});
  const {nativeDisplayBaselines:_,nativeAdvanceWitnesses:witness,nativeMixedBaselines:___,
    nativePitchWitness:____,nativeAuthoredRegions:_____,nativePdfAdjacent:______,nativeStyledBlanks:_______,...ordinary}=visible.design;
  const marked=witness?.texMarkedGlue?.preview===true?{basis:"reviewed-adopted-font" as const,documentSha256:witness.documentSha256,rows:[],texMarkedGlue:witness.texMarkedGlue}:undefined;
  const lexical=sourceLexicalPreviewWitness(visible);
  const sentence=witness?.texSentenceGaps?.preview===true||witness?.texPlainPreview===true?{basis:"reviewed-adopted-font" as const,documentSha256:witness.documentSha256,rows:witness.rows.filter(r=>witness.texSentenceGaps?.preview===true&&witness.texSentenceGaps.rows.some(g=>g.blockId===r.blockId)||witness.texPlainPreview===true&&r.plainRaggedWidthPt!==undefined),...(witness.texSentenceGaps?.preview===true?{texSentenceGaps:witness.texSentenceGaps}:{}),...(witness.texPlainPreview===true?{texPlainPreview:true as const,...(witness.titleRows?{titleRows:witness.titleRows}:{}),...(witness.texLinkedBullets?{texLinkedBullets:witness.texLinkedBullets}:{})}:{})}:undefined;
  const selected=sentence?{...sentence,...(marked?{texMarkedGlue:marked.texMarkedGlue}:{})}:marked??lexical;
  const preview=selected&&applicableNativeAdvanceWitnesses({...visible,design:{...ordinary,nativeAdvanceWitnesses:selected}});
  const design:typeof visible.design=preview?{...ordinary,nativeAdvanceWitnesses:preview}:ordinary;
  return {...visible,design};
}
function find<T extends { id: string }>(list: readonly T[], id: string): T {
  const x = list.find((x) => x.id === id);
  if (!x) throw Error("Item unavailable");
  return x;
}
interface StoredRow { data: string }
interface WorkspaceRow extends StoredRow { version: number }
type Operation = keyof typeof catalog;
const webLock = z.strictObject({ id, revision, mode: z.enum(resumeLockModes) });
type Command = { [Key in Operation]: {
  key: Key;
  args: z.output<(typeof catalog)[Key]["inputSchema"]>;
} }[Operation] | { key: "draft_lock"; args: z.output<typeof webLock> };

function parseCommand(key: string, input: unknown): Command {
  if (!Object.hasOwn(catalog, key)) throw new Error("Unknown operation");
  const operation = key as Operation;
  // Reject oversized widened trees before recursive editor/service parsing.
  if (isRecord(input) && (operation === "draft_save" || operation === "draft_verify")) {
    const issue=expandedTreeBudgetIssue(operation === "draft_save" ? input.children : input.expected);
    if(issue)throw Error(issue);
  }
  // The registry lookup uses the same key in both positions. Keep the
  // correlation TS loses through computed indexing as a discriminated union.
  return { key: operation, args: catalog[operation].inputSchema.parse(input) } as Command;
}

export function parseStoredDraft(json: string): StoredDraft {
  const draft: unknown = JSON.parse(json);
  if (!isRecord(draft) || typeof draft.id !== "string" ||
      typeof draft.revision !== "number" || !isRecord(draft.design) ||
      !Array.isArray(draft.children)) throw new Error("Invalid stored resume");
  // Preserve legacy text, types and layout data from existing revisions.
  return draft as unknown as StoredDraft;
}

function parseStoredWorkspace(json: string): Workspace {
  const value: unknown = JSON.parse(json);
  if (!isRecord(value) || !["folders", "templates", "drafts", "facts", "requests"]
      .every((key) => Array.isArray(value[key]))) throw new Error("Invalid stored workspace");
  if (!Array.isArray(value.edges)) value.edges = [];
  return value as unknown as Workspace;
}

const uuid = () => crypto.randomUUID();
export function operations(
  db: ResumeDatabase,
  uid: string,
  origin: string,
  demo = false,
  signedInEditor = false,
  fontAssets?: PortableFontFetcher,
  knowledgeAiEnv?: KnowledgeAiEnv,
) {
  const sql = (q: string, ...args: SqlValue[]) => db.prepare(q).bind(...args);
  async function at(id: string, rev: number): Promise<StoredDraft> {
    const row = await sql(
      "SELECT data FROM revisions WHERE uid=? AND draft=? AND revision=?",
      uid,
      id,
      rev,
    ).first<StoredRow>();
    if (!row) throw Error("Revision unavailable");
    return parseStoredDraft(row.data);
  }
  return async function call(key: string, input: unknown) {
    const command: Command = key === "draft_lock" && signedInEditor
      ? { key, args: webLock.parse(input) } : parseCommand(key, input);
    if (command.key === "account_identity") {
      const row = await sql("SELECT label FROM oauth_account_labels WHERE uid=?", uid).first<{ label: string }>();
      return { subject: uid, label: row?.label ?? `Resume AI account (${uid.slice(-8)})` };
    }
    if (command.key === "font_catalog") return discoverFonts(command.args);
    if (command.key === "skill_registry") return skillRegistry(origin);
    if (command.key === "import_stage") {
      const staged = stageImport(command.args);
      return { ...staged, children: children.parse(staged.children) };
    }
    if (command.key === "draft_verify") {
      const a = command.args;
      const draft = await at(a.id, a.revision);
      return { id: draft.id, revision: draft.revision, ...verifyTree(a.expected, draft.children) };
    }
    // Exact owned-revision reads deliberately run before the workspace seed/setup path.
    // They never initialise or modify a workspace, including an unavailable owner.
    if (command.key === "export_docx") {
      const { id, revision, includeContact = true, includeLinks = true, includeImages = false,
        filename = "resume-word", preflightOnly = false, includeExactReviewedFonts=false, ...options } = command.args;
      const draft = await at(id, revision);
      if (options.sectionIds?.some(sectionId => !draft.children.some(node =>
        node.id === sectionId && node.type === "section" && !node.hidden)))
        throw Error("Section selection unavailable");
      const selected = selectResumeExport(draft, { ...options, filename, includeContact, includeLinks, includeImages, format: "docx" });
      if (selected.empty) throw Error("Select content to export");
      const meta = { filename: selected.filename, mimeType: selected.mime, revision: selected.revision };
      let embedding:WordDocxOptions|undefined;
      if(hasWordNativeAdvances(selected.draft)&&fontAssets){embedding=await prepareWordNativeAdvances(selected.draft,fontAssets);await at(id,revision);}
      if(includeExactReviewedFonts){
        if(!inspectWordHistoricalRequirements(selected.draft).length)throw Error("No exact reviewed historical font is selected.");
        if(!fontAssets)throw Error("Licensed historical Word font assets unavailable. Try again or explicitly omit embedding.");
        embedding={...embedding,...await prepareWordHistoricalEmbedding(selected.draft,fontAssets)};
        // Font assets are public but asynchronous; recheck this owner's exact
        // immutable revision before returning any private preflight or bytes.
        await at(id,revision);
      }
      if (preflightOnly) return { ...meta, warnings: inspectResumeDocx(selected.draft,embedding) };
      const result = encodeResumeDocx(selected.draft,embedding);
      if (result.bytes.length > 1_000_000) throw Error("Word export exceeds the 1 MB transfer limit");
      return { ...meta, warnings: result.warnings, base64: Buffer.from(result.bytes).toString("base64") };
    }
    let row = await sql("SELECT * FROM workspaces WHERE uid=?", uid).first<WorkspaceRow>();
    if (!row) {
      await sql("INSERT OR IGNORE INTO workspaces VALUES(?,0,'{}')", uid).run();
    }
    if (!row?.version) {
      await sql(
        "UPDATE workspaces SET version=1,data=? WHERE uid=? AND version=0",
        JSON.stringify(seed(demo)),
        uid,
      ).run();
      row = await sql("SELECT * FROM workspaces WHERE uid=?", uid).first<WorkspaceRow>();
    }
    if (!row) throw Error("Workspace unavailable");
    const s = parseStoredWorkspace(row.data);
    const get = (key: string) => find(s.drafts, key);
    // Offer new layouts to existing accounts once, preserving edits and deletions.
    const installed = new Set(
      s.installedLayouts || s.templates.map((t) => t.id),
    );
    for (const template of layoutPresets) {
      if (!installed.has(template.id))
        s.templates.push(structuredClone(template));
      installed.add(template.id);
    }
    s.installedLayouts = layoutPresets.map((t) => t.id);
    const current = ({ id, revision }: { id: string; revision?: number }) => {
      const d = get(id);
      if (d.revision !== revision)
        throw Error("Revision conflict. Reload and compare your changes.");
      return d;
    };
    function addDraft(draft: StoredDraft) {
      // Only the authenticated MCP path creates tagged drafts automatically.
      s.drafts.push(signedInEditor ? draft : { ...draft, aiTagged: true });
    }
    function replace(d: StoredDraft, v: StoredDraft) {
      assertResumeEdit(d, v);
      s.drafts[s.drafts.indexOf(d)] = {
        ...v,
        archivedAt: d.archivedAt,
        archivedFrom: d.archivedFrom,
        aiTagged: d.aiTagged,
        lockMode: d.lockMode,
        slug: d.slug,
        publishedRevision: d.publishedRevision,
        publishedPdfId: d.publishedPdfId,
      };
    }
    function save<T extends { id: string }>(list: T[], entry: Omit<T, "id"> & { id?: string }) {
      if (entry.id) Object.assign(find(list, entry.id), entry);
      else list.push({ ...entry, id: uuid() } as T);
    }
    const removeFrom = <T extends { id: string }>(list: T[], id: string) =>
      list.splice(list.indexOf(find(list, id)), 1);
    let stagedPdf: { id: string; draft: string; revision: number; bytes: Uint8Array } | undefined;
    let previousPdfId: string | null | undefined;
    let extractSummary: { createdCount: number; linkedCount: number; edgeCount: number } | undefined;
    switch (command.key) {
      case "draft_batch": {
        const drafts = applyDraftBatch(s.drafts, command.args, s.folders);
        if (drafts.length === s.drafts.length && drafts.every((draft, i) => draft === s.drafts[i])) {
          return { ...s, version: row.version };
        }
        s.drafts = drafts;
        break;
      }
      case "draft_lock": {
        const { mode, ...anchor } = command.args;
        const d = current(anchor);
        if ((d.lockMode ?? "unlocked") === mode) return { ...s, version: row.version };
        // New revision invalidates every stale editor or proposal, even after unlocking.
        d.parents = [{ draftId: d.id, revision: d.revision }];
        d.revision++;
        d.lockMode = mode === "unlocked" ? undefined : mode;
        break;
      }
      case "export_latex_zip": {
        const { id, revision, includeContact = true, includeLinks = true, includeImages = false, includeFonts = false, filename = "resume-latex", ...options } = command.args;
        const selected = selectResumeExport(await at(id, revision), { ...options, filename, includeContact, includeLinks, includeImages, format: "latex" });
        if (selected.empty) throw Error("Select content to export");
        const needsFonts=includeFonts&&requestedPortableFamilies(selected.draft).length>0;
        if(needsFonts&&!fontAssets)throw Error("Licensed font assets unavailable. Try again or explicitly omit fonts.");
        const fonts=needsFonts?await loadPortableFonts(selected.draft,fontAssets):undefined;
        const bytes = latexZip(selected.draft,fonts);
        const limit=includeFonts?maxPortableFontProjectBytes:1_000_000;
        if (bytes.length > limit) throw Error("LaTeX export exceeds the bounded transfer limit");
        return { filename: selected.filename, mimeType: selected.mime, revision: selected.revision, base64: Buffer.from(bytes).toString("base64") };
      }
      case "export_latex": {
        const a = command.args;
        return { source: latex(project(await at(a.id, a.revision))) };
      }
      case "import_template": {
        const a = command.args;
        return { design: importTemplate(a.source) };
      }
      case "workspace":
        return { ...s, version: row.version };
      case "history": {
        const a = command.args;
        return (
          await sql(
            "SELECT data FROM revisions WHERE uid=? AND draft=? AND revision<? ORDER BY revision DESC LIMIT 30",
            uid,
            a.id,
            get(a.id).revision,
          ).all<StoredRow>()
        ).results.map((x) => parseStoredDraft(x.data));
      }
      case "history_metadata": {
        const draft = get(command.args.id);
        // Match the current and 30 earlier revisions returned by history.
        // Include a still-published snapshot outside that window if available.
        // Joining the owned immutable revisions also guards against orphans.
        return (await sql(
          `SELECT t.revision, t.saved_at AS savedAt FROM revision_times t
           JOIN revisions r ON r.uid=t.uid AND r.draft=t.draft AND r.revision=t.revision
           WHERE t.uid=? AND t.draft=? AND (
             t.revision IN (SELECT revision FROM revisions WHERE uid=? AND draft=? AND revision<=? ORDER BY revision DESC LIMIT 31)
             OR t.revision=?
           ) ORDER BY t.revision DESC LIMIT 32`,
          uid, draft.id, uid, draft.id, draft.revision, draft.publishedRevision ?? null,
        ).all<{ revision: number; savedAt: number }>()).results;
      }
      case "published_snapshot": {
        const draft = get(command.args.id);
        if (!draft.slug || !draft.publishedRevision) return null;
        return at(draft.id, draft.publishedRevision);
      }
      case "resume_preview": {
        const a = command.args;
        return {
          url: origin + "/?draft=" + a.id + "&revision=" + a.revision,
          draft: project(await at(a.id, a.revision)),
        };
      }
      case "folder_save": {
        const a = command.args;
        save(s.folders, a);
        break;
      }
      case "template_save": {
        const a = command.args;
        save(s.templates, a);
        break;
      }
      case "fact_save": {
        const { id, category, text, content, status, sourceKind, confidence, tags, entities, locked } = command.args;
        const fact: WorkspaceFact = id
          ? find(s.facts, id)
          : { id: uuid(), category, text, revision: 0 };
        if (!id) s.facts.push(fact);
        Object.assign(fact, {
          category,
          text,
          revision: (fact.revision || 0) + 1,
          ...(status !== undefined ? { status } : {}),
          ...(sourceKind !== undefined ? { sourceKind } : {}),
          ...(confidence !== undefined ? { confidence } : {}),
          ...(tags !== undefined ? { tags } : {}),
          ...(entities !== undefined ? { entities } : {}),
          ...(locked !== undefined ? { locked } : {}),
          updatedAt: Date.now(),
        });
        if (content?.[0]) fact.content = factContent({ ...content[0], text });
        else if (fact.content) fact.content = { ...fact.content, text };
        break;
      }
      case "edge_save": {
        const a = command.args;
        const edges = (s.edges ??= []);
        const factIds = new Set(s.facts.map((f) => f.id));
        validateKnowledgeEdge(a, factIds);
        const edgeId = canonicalEdgeId(a);
        const nextEdge = { ...a, id: edgeId };
        const byId = edges.findIndex((e) => canonicalEdgeId(e) === edgeId);
        const byTuple = edges.findIndex((e) => e.from === a.from && e.to === a.to && e.type === a.type);
        const idx = byId !== -1 ? byId : byTuple;
        if (idx === -1) edges.push(nextEdge);
        else edges[idx] = { ...edges[idx], ...nextEdge };
        break;
      }
      case "edge_delete": {
        const edges = (s.edges ??= []);
        const idx = edges.findIndex((e) => canonicalEdgeId(e) === command.args.id);
        if (idx === -1) throw Error("Item unavailable");
        edges.splice(idx, 1);
        break;
      }
      case "fact_verify": {
        const { id, status, confidence, locked } = command.args;
        const fact = find(s.facts, id);
        fact.status = status;
        if (confidence !== undefined) fact.confidence = confidence;
        if (locked !== undefined) fact.locked = locked;
        fact.updatedAt = Date.now();
        break;
      }
      case "fact_merge": {
        const { sourceId, targetId } = command.args;
        if (s.drafts.some((d) => d.lockMode === "resume" && draftReferencesFact(d, sourceId))) {
          throw Error("Cannot merge a fact referenced by a locked resume");
        }
        const merged = mergeFactsInWorkspace(s.facts, s.edges ?? [], s.drafts, sourceId, targetId);
        s.facts = merged.facts;
        s.edges = merged.edges;
        s.drafts = merged.drafts;
        break;
      }
      case "knowledge_graph": {
        const { category, status } = command.args;
        const facts = s.facts.filter((f) => {
          if (category && f.category.toLowerCase() !== category.toLowerCase()) return false;
          if (status && (f.status ?? "verified") !== status) return false;
          return true;
        });
        const factIds = new Set(facts.map((f) => f.id));
        const edges = (s.edges ?? []).filter((e) => factIds.has(e.from) && factIds.has(e.to));
        const backlinksByFact = Object.fromEntries(
          facts.map((f) => [f.id, factBacklinks(s.drafts, f.id, f.revision)]),
        );
        return {
          facts,
          edges,
          backlinksByFact,
          summary: graphSummary(s.facts, s.edges ?? [], s.drafts),
        };
      }
      case "knowledge_search": {
        const { query = "", category, status, tag, entity, limit = 50 } = command.args;
        const rawHits = await searchKnowledgeIndex(
          db,
          uid,
          query,
          { category, status, limit: 200 },
          s.facts,
        );
        const tagKey = tag?.trim().toLowerCase();
        const entityKey = entity?.trim().toLowerCase();
        const filtered = rawHits.filter((hit) => {
          if (tagKey && !hit.tags.some((t) => t.toLowerCase() === tagKey)) return false;
          if (entityKey && !hit.entities.some((e) => e.toLowerCase() === entityKey)) return false;
          return true;
        });
        return {
          results: filtered.slice(0, limit).map((hit) => {
            const links = factBacklinks(s.drafts, hit.id, hit.revision);
            return {
              ...hit,
              backlinkCount: links.length,
              staleCount: links.filter((l) => l.stale).length,
            };
          }),
          total: filtered.length,
        };
      }
      case "knowledge_match": {
        const { text, sectionTitle, nodeType, limit, useAi } = command.args;
        return await classifyClaimWithOptionalAi({
          env: knowledgeAiEnv,
          db,
          uid,
          text,
          sectionTitle,
          nodeType,
          facts: s.facts,
          limit,
          allowAi: useAi === true,
        });
      }
      case "resume_extract_facts": {
        const a = command.args;
        const d = a.revision !== undefined ? current({ id: a.id, revision: a.revision }) : get(a.id);
        assertResumeWritable(d);
        const extracted = extractFactsFromDraft(d, s.facts, s.edges ?? [], {
          markUnverified: a.markUnverified,
        });
        s.facts = extracted.facts;
        s.edges = extracted.edges;
        if (extracted.draftChanged) {
          replace(d, {
            ...extracted.draft,
            revision: d.revision + 1,
            parents: [{ draftId: d.id, revision: d.revision }],
          });
        }
        extractSummary = {
          createdCount: extracted.createdCount,
          linkedCount: extracted.linkedCount,
          edgeCount: extracted.edgeCount,
        };
        break;
      }
      case "resume_derive": {
        const a = command.args;
        find(s.folders, a.folderId);
        const seen = new Set<string>();
        const selectedFacts = a.factIds.flatMap((factId) => {
          if (seen.has(factId)) return [];
          seen.add(factId);
          return [find(s.facts, factId)];
        });
        const baseDraft = a.baseDraftId ? get(a.baseDraftId) : undefined;
        const children = deriveDraftChildrenFromFacts(selectedFacts, s.edges ?? [], {
          baseDraft,
          origin: signedInEditor ? "manual" : "mcp",
        });
        const design = a.design
          ? { ...(baseDraft?.design ?? layoutPresets[0].design), ...a.design }
          : structuredClone(baseDraft?.design ?? layoutPresets[0].design);
        addDraft(
          createDraft({
            id: uuid(),
            folderId: a.folderId,
            name: a.name,
            children,
            design,
          }),
        );
        break;
      }
      case "draft_save": {
        const a = command.args;
        find(s.folders, a.folderId);
        const d=a.id?current({id:a.id,revision:a.revision}):undefined;
        if(d)assertResumeWritable(d);
        if(d?.archivedAt!=null&&a.folderId!==d.folderId)throw Error("Restore the archived resume before moving it.");
        let design=a.design;
        const photo=a.photo===undefined?d?.photo:a.photo;
        if(design.flowPlan&&!applicableEditableFlowPlan({children:a.children,design,photo})){
          // If an ordinary unlocked edit makes an unchanged reviewed plan
          // stale, preserve all edited content in canonical single flow.
          // New malformed plans and template-locked changes are rejected.
          if(!d||d.lockMode==="template"||JSON.stringify(design.flowPlan)!==JSON.stringify(d.design.flowPlan))
            throw Error("Reviewed source flow no longer matches the visible roots or conflicts with the template or portrait.");
          const {flowPlan:_,...ordinary}=design;design=ordinary;
        }
        // The editor's independently reviewed display evidence has the
        // same owner-only creation/change boundary as other source witnesses.
        // Ordinary MCP flow changes/removal and unchanged stored (including
        // stale) evidence remain legal; renderers still validate applicability.
        if(!signedInEditor&&design.flowPlan){
          const previous=d?.design.flowPlan?.filter(s=>s.mode==="columns")??[];
          for(const segment of design.flowPlan){
            if(segment.mode!=="columns")continue;
            if(segment.firstDisplayBox&&!previous.some(s=>JSON.stringify(s.firstDisplayBox)===JSON.stringify(segment.firstDisplayBox))||
               segment.thirdLeadBaseline&&!previous.some(s=>JSON.stringify(s.thirdLeadBaseline)===JSON.stringify(segment.thirdLeadBaseline)))
              throw Error("New display geometry witnesses require the owner's explicit source review in the editor.");
          }
        }
        if(design.nativeDisplayBaselines&&(!d||JSON.stringify(design.nativeDisplayBaselines)!==JSON.stringify(d.design.nativeDisplayBaselines))){
          if(!signedInEditor)throw Error("New native display baseline witnesses require the owner's explicit source review in the editor.");
          if(!applicableNativeDisplayBaselines({children:a.children,design,photo}))throw Error("Reviewed native display baseline witness does not match the complete editable source projection.");
          // Preserve unchanged stale witness on stored locked documents; all
          // native/public/selected projections independently strip it.
        }
        if(design.nativeAdvanceWitnesses&&(!d||JSON.stringify(design.nativeAdvanceWitnesses)!==JSON.stringify(d.design.nativeAdvanceWitnesses))){
          if(!signedInEditor)throw Error("New native lexical advance witnesses require the owner's explicit source review in the editor.");
          if(!applicableNativeAdvanceWitnesses({children:a.children,design,photo}))throw Error("Reviewed native lexical advance witness does not match complete editable source projection.");
        }
        if(design.nativeMixedBaselines&&(!d||JSON.stringify(design.nativeMixedBaselines)!==JSON.stringify(d.design.nativeMixedBaselines))){
          if(!signedInEditor)throw Error("New native mixed baseline witnesses require the owner’s explicit source review in the editor.");
          if(!applicableNativeMixedBaselines({children:a.children,design,photo}))throw Error("Reviewed native mixed baseline witness does not match complete editable source projection.");
        }
        if(design.nativePitchWitness&&(!d||JSON.stringify(design.nativePitchWitness)!==JSON.stringify(d.design.nativePitchWitness))){
          if(!signedInEditor)throw Error("New native PDF line pitch witnesses require the owner's explicit source review in the editor.");
          if(!applicableNativePitchWitness({children:a.children,design,photo}))throw Error("Reviewed native PDF line pitch witness does not match complete editable source projection.");
        }
        if(design.nativeAuthoredRegions&&(!d||JSON.stringify(design.nativeAuthoredRegions)!==JSON.stringify(d.design.nativeAuthoredRegions))){
          if(!signedInEditor)throw Error("New native authored region witnesses require the owner’s explicit source review in the editor.");
          if(!applicableNativeAuthoredRegions({children:a.children,design,photo}))throw Error("Reviewed native authored region witness does not match complete editable source projection.");
        }
        if(design.nativePdfAdjacent&&(!d||JSON.stringify(design.nativePdfAdjacent)!==JSON.stringify(d.design.nativePdfAdjacent))){
          if(!signedInEditor)throw Error("New native PDF adjacent witnesses require the owner’s explicit source review in the editor.");
          if(!applicableNativePdfAdjacent({children:a.children,design,photo}))throw Error("Reviewed native PDF adjacent witness does not match complete editable source projection.");
        }
        if(design.nativeStyledBlanks&&(!d||JSON.stringify(design.nativeStyledBlanks)!==JSON.stringify(d.design.nativeStyledBlanks))){
          if(!signedInEditor)throw Error("New styled PDF lexical witnesses require the owner’s explicit source review in the editor.");
          if(!applicableNativeStyledBlanks({children:a.children,design,photo}))throw Error("Reviewed styled PDF lexical witness does not match complete editable source projection.");
        }
        let data = createDraft({ ...a, design, photo, id: a.id || uuid() });
        if (a.autoGround) {
          const grounded = groundDraftClaims(data, s.facts, s.edges ?? [], {
            origin: signedInEditor ? "auto" : "mcp",
            sourceKind: signedInEditor ? "auto_recreated" : "mcp",
          });
          s.facts = grounded.facts;
          s.edges = grounded.edges;
          data = grounded.draft;
        }
        if (!d) addDraft(data);
        else {
          replace(d, {
            ...data,
            photo: a.photo === undefined ? d.photo : a.photo,
            origin: d.origin,
            revision: d.revision + 1,
            parents: [{ draftId: d.id, revision: d.revision }],
          });
        }
        break;
      }
      case "draft_fork": {
        const a = command.args;
        const head = get(a.id);
        assertResumeWritable(head);
        const d = await at(a.id, a.revision);
        if (head.lockMode === "template" && head.revision !== a.revision) throw Error("Cannot fork older template while locked");
        addDraft(
          { ...forkDraft({ ...d, folderId: head.folderId }, { id: uuid(), name: a.name }), lockMode: head.lockMode },
        );
        break;
      }
      case "restore": {
        const a = command.args;
        const d = current(a),
          old = await at(a.id, a.fromRevision);
        replace(d, {
          ...d,
          children: old.children,
          design: old.design,
          photo: old.photo,
          parents: [{ draftId: d.id, revision: d.revision }],
          revision: d.revision + 1,
        });
        break;
      }
      case "publish": {
        const a = command.args;
        const d = current(a);
        assertResumeWritable(d);
        previousPdfId = d.publishedPdfId;
        if (a.slug) {
          if (!a.pdfBase64) throw Error("Generate the PDF for this saved revision before publishing");
          stagedPdf = { id: uuid(), draft: d.id, revision: d.revision, bytes: publishedPdfBytes(a.pdfBase64) };
        } else if (a.pdfBase64 !== undefined) throw Error("Unpublish does not accept PDF data");
        d.slug = a.slug;
        d.publishedRevision = a.slug ? d.revision : null;
        d.publishedPdfId = stagedPdf?.id ?? null;
        break;
      }
      case "remove": {
        const a = command.args;
        switch (a.collection) {
          case "drafts":
            if (get(a.id).lockMode === "template") throw Error("Unlock the template before deleting.");
            assertResumeWritable(get(a.id));
            if (get(a.id).slug) throw Error("Unpublish first");
            removeFrom(s.drafts, a.id);
            break;
          case "folders":
            find(s.folders, a.id);
            if (s.drafts.some((d) => d.folderId === a.id))
              throw Error("Empty the folder first, including archived resumes.");
            removeFrom(s.folders, a.id);
            break;
          case "facts": {
            removeFrom(s.facts, a.id);
            const edges = (s.edges ??= []);
            const unlocked = s.drafts.filter((d) => d.lockMode !== "resume");
            const cleaned = removeFactReferences(edges, unlocked, a.id);
            s.edges = cleaned.edges;
            const byId = new Map(cleaned.drafts.map((d) => [d.id, d]));
            s.drafts = s.drafts.map((d) => byId.get(d.id) ?? d);
            break;
          }
          case "templates": removeFrom(s.templates, a.id); break;
        }
        break;
      }
      case "block_id":
      case "block_get":
      case "block_propose": {
        const target = command.key === "block_id" ? command.args : parseReference(command.args.reference);
        const d = get(target.id);
        const published = target.state === "published";
        if (published && (!d.slug || d.publishedRevision !== target.revision))
          throw Error("This publication is no longer current");
        const snapshot = await at(target.id, target.revision);
        const { node } = selectNode(snapshot, target.nodeId);
        const reference = blockReference(snapshot, node.id, target.state);
        if (command.key === "block_id") return { reference };
        if (command.key === "block_get")
          return {
            reference,
            ...target,
            node,
            currentRevision: d.revision,
            preview: published
              ? origin + "/r/" + d.slug
              : origin +
                "/?draft=" +
                target.id +
                "&revision=" +
                target.revision,
          };
        assertResumeWritable(d);
        if (d.revision !== target.revision)
          throw Error(
            "Revision conflict. Copy the current block ID or fork the referenced revision.",
          );
        const selection = selectNode(d, node.id);
        const proposal = proposePatch(selection, command.args.edits);
        assertResumeEdit(d, acceptPatch(d, selection, proposal));
        let groundings: Record<string, FactLink[]> | undefined;
        if (command.args.autoGround) {
          groundings = {};
          for (const edit of command.args.edits) {
            const trimmed = edit.text.trim();
            if (!trimmed) continue;
            const res = groundClaimOrRecreate(
              {
                text: trimmed,
                origin: signedInEditor ? "auto" : "mcp",
                sourceKind: signedInEditor ? "auto_recreated" : "mcp",
              },
              s.facts,
            );
            if (res.createdFact) s.facts.push(res.createdFact);
            groundings[edit.blockId] = res.links;
          }
        }
        s.requests.push({
          id: uuid(),
          draftId: d.id,
          revision: d.revision,
          nodeId: node.id,
          instruction: command.args.instruction,
          proposal,
          reference,
          ...(groundings && Object.keys(groundings).length ? { groundings } : {}),
        });
        break;
      }
      case "send_ai": {
        const a = command.args;
        const d = current(a);
        assertResumeWritable(d);
        selectNode(d, a.nodeId);
        s.requests.push({
          id: uuid(),
          draftId: a.id,
          revision: d.revision,
          nodeId: a.nodeId,
          instruction: a.instruction,
        });
        break;
      }
      case "selection_list":
        return s.requests.map((r) => ({
          ...r,
          selection: selectNode(get(r.draftId), r.nodeId),
        }));
      case "selection_propose":
      case "review_ai": {
        const r = find(s.requests, command.args.requestId),
          d = get(r.draftId),
          selection = selectNode(d, r.nodeId);
        if (command.key === "selection_propose") {
          assertResumeWritable(d);
          if (r.proposal) throw Error("Proposal already awaiting review");
          const proposal = proposePatch(selection, command.args.edits);
          assertResumeEdit(d, acceptPatch(d, selection, proposal));
          r.proposal = proposal;
          if (command.args.autoGround) {
            const groundings: Record<string, FactLink[]> = {};
            for (const edit of command.args.edits) {
              const trimmed = edit.text.trim();
              if (!trimmed) continue;
              const res = groundClaimOrRecreate(
                {
                  text: trimmed,
                  origin: signedInEditor ? "auto" : "mcp",
                  sourceKind: signedInEditor ? "auto_recreated" : "mcp",
                },
                s.facts,
              );
              if (res.createdFact) s.facts.push(res.createdFact);
              groundings[edit.blockId] = res.links;
            }
            if (Object.keys(groundings).length) r.groundings = groundings;
          }
        } else {
          if (command.args.accept) {
            if (!r.proposal) throw Error("No proposal awaiting review");
            const accepted = acceptPatch(d, selection, r.proposal);
            if (r.groundings) {
              const applyLinks = (nodes: typeof accepted.children): typeof accepted.children =>
                nodes.map((n) => {
                  const staged = r.groundings?.[n.id];
                  const merged = staged?.length
                    ? normalizeNodeGrounding({
                        factId: staged[0].factId,
                        grounding: [...(n.grounding ?? []), ...staged],
                      })
                    : undefined;
                  return {
                    ...n,
                    ...(merged ? { factId: merged[0].factId, grounding: merged } : {}),
                    ...(n.children ? { children: applyLinks(n.children) } : {}),
                  };
                });
              accepted.children = applyLinks(accepted.children);
            }
            replace(d, accepted);
          }
          s.requests.splice(s.requests.indexOf(r), 1);
        }
        break;
      }
      case "draft_compare":
      case "draft_merge": {
        const a = command.args;
        const d = current(a),
          src = get(a.sourceId);
        if (src.origin?.draftId !== d.id || src.revision !== a.sourceRevision)
          throw Error("Expected current direct fork");
        const base = await at(d.id, src.origin.revision);
        if (command.key === "draft_compare") return compareDrafts(base, d, src);
        const result = mergeDrafts(base, d, src, {
          ...command.args,
          baseRevision: d.revision,
        });
        if (result.conflicts.length || !result.draft)
          throw Error("Resolve conflicting edits first");
        replace(d, result.draft);
        break;
      }
    }
    s.requests = s.requests.filter((r) =>
      s.drafts.some((d) => d.id === r.draftId && d.revision === r.revision),
    );
    const json = JSON.stringify(s);
    if (new TextEncoder().encode(json).length > 850000)
      throw Error("Workspace exceeds 850 KB");
    // Stage in private origin storage. The artifact becomes public only when
    // the workspace CAS commits its pointer and publication in one transaction.
    if (stagedPdf) {
      const staged = await sql(
        "INSERT INTO published_pdf_artifacts (id,uid,draft,revision,pdf,created_at) VALUES (?,?,?,?,?,?)",
        stagedPdf.id, uid, stagedPdf.draft, stagedPdf.revision, stagedPdf.bytes, Date.now(),
      ).run();
      if (!staged.success || !staged.meta.changes) throw Error("Could not store the PDF; nothing was published");
    }
    const discard = (artifact: string) => sql(
      "DELETE FROM published_pdf_artifacts WHERE id=? AND uid=?",
      artifact, uid,
    ).run().catch(() => {});
    try {
      const write = await sql(
        "UPDATE workspaces SET version=version+1,data=? WHERE uid=? AND version=?",
        json,
        uid,
        row.version,
      ).run().catch((e) => {
        throw Error(String(e).includes("UNIQUE") ? "Path already taken" : "Save failed");
      });
      if (!write.meta.changes) throw Error("Workspace changed, retry");
    } catch (error) {
      // A D1 transport error may hide a committed CAS. Don't remove bytes still
      // named by a live workspace pointer.
      if (stagedPdf) await sql(
        "DELETE FROM published_pdf_artifacts WHERE id=? AND uid=? AND NOT EXISTS (SELECT 1 FROM workspaces w JOIN json_each(w.data,'$.drafts') d WHERE w.uid=? AND json_extract(d.value,'$.publishedPdfId')=?)",
        stagedPdf.id, uid, uid, stagedPdf.id,
      ).run().catch(() => {});
      throw error;
    }
    if (previousPdfId) await discard(previousPdfId);
    await syncKnowledgeIndex(db, uid, s);
    const nextWorkspace = { ...s, version: row.version + 1 };
    if (extractSummary) return { workspace: nextWorkspace, ...extractSummary };
    return nextWorkspace;
  };
}
