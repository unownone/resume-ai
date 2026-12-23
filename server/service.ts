import { applicableEditableFlowPlan, flowLimits, validateFirstDisplayBox } from "../packages/domain/flow-layout.ts";
import { assertResumeEdit, assertResumeWritable, resumeLockModes } from "../packages/domain/resume-lock.ts";
import { importEvidence, stageImport } from "./import-evidence.ts";
import { semanticTypographySchema } from "../packages/domain/date-typography-schema.ts";
import { edgeMarginMm, nameSizePt } from "../packages/domain/page-design.ts";
import { encodeResumeDocx, inspectResumeDocx } from "../packages/word/export.ts";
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
const editableFlowPlanSchema=z.array(z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("single"),blocks:flowRoots.min(1),newPage:z.boolean(),topInsetMm:flowTopInset}),
  z.strictObject({mode:z.literal("columns"),lead:flowRoots,left:flowRoots.min(1),right:flowRoots.min(1),
    leftFraction:z.number().min(flowLimits.minFraction).max(flowLimits.maxFraction),
    gutterPt:z.number().min(flowLimits.minGutterPt).max(flowLimits.maxGutterPt),
    readingOrder:z.enum(["left-first","right-first"]),newPage:z.boolean(),leftPanel:editableFlowPanelSchema.optional(),topInsetMm:flowTopInset,firstDisplayBox:displayBoxSchema.optional()}),
])).min(1).max(flowLimits.segments);
const style = z.object({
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
  marginTop: true, marginRight: true, marginBottom: true, marginLeft: true, typography: true, flowPlan: true,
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
    "Export an exact owned revision as one editable Word document. Use preflightOnly first to review compatibility and font warnings. Portraits require explicit opt-in. Never saves or publishes.",
    { ...head, sectionIds: z.array(id).max(500).optional(), includeContact: z.boolean().optional(), includeLinks: z.boolean().optional(),
      includeImages: z.boolean().optional(), paper: z.enum(["A4", "Letter"]).optional(), filename: z.string().max(150).optional(),
      preflightOnly: z.boolean().optional() }, "read",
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
  draft_save: schema(
    "Create a private resume or save complete children. Preserve each parent, list, stable ID and richText runs on edits. Supply current revision. Use draft_verify to compare the stored result.",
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
    },
  ),
  draft_fork: schema("Fork a private resume from a specific revision.", {
    ...head,
    name,
  }),
  history: schema("Read previous revisions.", { id }, "read"),
  published_snapshot: schema("Read the latest published snapshot within your own workspace, or null.", { id }, "read"),
  restore: schema("Restore a historical version as a new revision.", {
    ...head,
    fromRevision: revision,
  }),
  fact_save: schema("Create or correct a categorized knowledge block.", {
    id: id.optional(),
    category: name,
    text: z.string().trim().min(1).max(12000),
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
    "Suggest text and optional richText runs using a copied block ID. Owner approves in History. Does not publish or change the draft.",
    {
      reference: z.string().max(256),
      instruction: z.string().trim().min(1).max(2000),
      edits: z
        .array(blockEdit)
        .min(1),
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
    "Propose a text change within a pending selection. Owner must accept.",
    {
      requestId: id,
      edits: z
        .array(blockEdit)
        .min(1),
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
  const {flowPlan:_,...ordinary}=d.design;
  const applicable=applicableEditableFlowPlan(d),design=applicable?{...d.design,flowPlan:applicable}:ordinary;
  return {
    id: d.id,
    revision: d.revision,
    design,
    ...(d.photo && d.design.layout !== undefined && layouts[d.design.layout]?.photo ? { photo: d.photo } : {}),
    children: projectVisibleNodes(d.children),
  };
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
  return value as unknown as Workspace;
}

const uuid = () => crypto.randomUUID();
export function operations(db: ResumeDatabase, uid: string, origin: string, demo = false, signedInEditor = false, fontAssets?:PortableFontFetcher) {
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
        filename = "resume-word", preflightOnly = false, ...options } = command.args;
      const draft = await at(id, revision);
      if (options.sectionIds?.some(sectionId => !draft.children.some(node =>
        node.id === sectionId && node.type === "section" && !node.hidden)))
        throw Error("Section selection unavailable");
      const selected = selectResumeExport(draft, { ...options, filename, includeContact, includeLinks, includeImages, format: "docx" });
      if (selected.empty) throw Error("Select content to export");
      const meta = { filename: selected.filename, mimeType: selected.mime, revision: selected.revision };
      if (preflightOnly) return { ...meta, warnings: inspectResumeDocx(selected.draft) };
      const result = encodeResumeDocx(selected.draft);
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
    function replace(d: StoredDraft, v: StoredDraft) {
      assertResumeEdit(d, v);
      s.drafts[s.drafts.indexOf(d)] = {
        ...v,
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
    switch (command.key) {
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
        const { id, category, text } = command.args;
        const fact: WorkspaceFact = id
          ? find(s.facts, id)
          : { id: uuid(), category, text, revision: 0 };
        if (!id) s.facts.push(fact);
        Object.assign(fact, { category, text, revision: (fact.revision || 0) + 1 });
        break;
      }
      case "draft_save": {
        const a = command.args;
        find(s.folders, a.folderId);
        const d=a.id?current({id:a.id,revision:a.revision}):undefined;
        if(d)assertResumeWritable(d);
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
        const data = createDraft({ ...a, design, photo, id: a.id || uuid() });
        if (!d) s.drafts.push(data);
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
        s.drafts.push(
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
              throw Error("Empty the folder first");
            removeFrom(s.folders, a.id);
            break;
          case "facts": removeFrom(s.facts, a.id); break;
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
        s.requests.push({
          id: uuid(),
          draftId: d.id,
          revision: d.revision,
          nodeId: node.id,
          instruction: command.args.instruction,
          proposal,
          reference,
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
        } else {
          if (command.args.accept) {
            if (!r.proposal) throw Error("No proposal awaiting review");
            replace(d, acceptPatch(d, selection, r.proposal));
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
    return { ...s, version: row.version + 1 };
  };
}
