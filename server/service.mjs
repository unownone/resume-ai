import { latex, importTemplate } from "../packages/latex/index.mjs";
import { z } from "zod";
import { blockEdit, childrenSchema, id, projectVisibleNodes, verifyTree } from "./resume-contract.mjs";
import { skillRegistry } from "../skills/registry.mjs";
import {
  createDraft,
  forkDraft,
  selectNode,
  proposePatch,
  acceptPatch,
  compareDrafts,
  mergeDrafts,
} from "../packages/domain/index.mjs";
import {
  parseReference,
  blockReference,
} from "../packages/domain/reference.mjs";
import {
  layouts,
  layoutIds,
  layoutPresets,
} from "../packages/templates/index.mjs";
import { seed } from "./seed.mjs";
const name = z.string().trim().min(1).max(150),
  revision = z.number().int().positive();
const style = z.object({
  layout: z.enum(layoutIds).optional(),
  font: z.enum(["Instrument Sans", "Source Serif 4", "Inter"]),
  size: z.number().min(8).max(20),
  gap: z.number().min(0).max(40),
  margin: z.number().min(6).max(35),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  align: z.enum(["left", "center"]),
  paper: z.enum(["A4", "Letter"]),
});
const children = childrenSchema(style);
const edit = { id: id.optional(), name },
  head = { id, revision };
const schema = (description, fields, scope = "write") => ({
  description,
  inputSchema: z.strictObject(fields),
  scope,
});
export const catalog = {
  skill_registry: schema("Discover versioned, repo-backed Resume AI skills and their tool and scope requirements.", {}, "read"),
  draft_verify: schema(
    "Compare an expected complete tree against a stored private revision. Reports differences in hierarchy, order, text, links, or styling; never mutates the draft.",
    { ...head, expected: children }, "read",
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
    "Publish this exact revision at /r/slug or revoke with null. Require user approval.",
    {
      ...head,
      slug: z
        .string()
        .regex(/^[a-z0-9-]{1,60}$/)
        .nullable(),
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
export function project(d) {
  return {
    id: d.id,
    revision: d.revision,
    design: d.design,
    ...(d.photo && layouts[d.design.layout]?.photo ? { photo: d.photo } : {}),
    children: projectVisibleNodes(d.children),
  };
}
function find(list, id) {
  const x = list.find((x) => x.id === id);
  if (!x) throw Error("Item unavailable");
  return x;
}
const uuid = () => crypto.randomUUID();
export function operations(db, uid, origin, demo = false) {
  const sql = (q, ...args) => db.prepare(q).bind(...args);
  async function at(id, rev) {
    const row = await sql(
      "SELECT data FROM revisions WHERE uid=? AND draft=? AND revision=?",
      uid,
      id,
      rev,
    ).first();
    if (!row) throw Error("Revision unavailable");
    return JSON.parse(row.data);
  }
  return async function call(key, input) {
    if (!Object.hasOwn(catalog, key)) throw Error("Unknown operation");
    const a = catalog[key].inputSchema.parse(input);
    if (key === "skill_registry") return skillRegistry(origin);
    if (key === "draft_verify") {
      const draft = await at(a.id, a.revision);
      return { id: draft.id, revision: draft.revision, ...verifyTree(a.expected, draft.children) };
    }
    let row = await sql("SELECT * FROM workspaces WHERE uid=?", uid).first();
    if (!row) {
      await sql("INSERT OR IGNORE INTO workspaces VALUES(?,0,'{}')", uid).run();
    }
    if (!row?.version) {
      await sql(
        "UPDATE workspaces SET version=1,data=? WHERE uid=? AND version=0",
        JSON.stringify(seed(demo)),
        uid,
      ).run();
      row = await sql("SELECT * FROM workspaces WHERE uid=?", uid).first();
    }
    const s = JSON.parse(row.data),
      get = (key) => find(s.drafts, key);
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
    const current = () => {
      const d = get(a.id);
      if (d.revision !== a.revision)
        throw Error("Revision conflict. Reload and compare your changes.");
      return d;
    };
    function replace(d, v) {
      s.drafts[s.drafts.indexOf(d)] = {
        ...v,
        slug: d.slug,
        publishedRevision: d.publishedRevision,
      };
    }
    function save(list) {
      if (a.id) Object.assign(find(list, a.id), a);
      else list.push({ ...a, id: uuid() });
    }
    switch (key) {
      case "export_latex":
        return { source: latex(project(await at(a.id, a.revision))) };
      case "import_template":
        return { design: importTemplate(a.source) };
      case "workspace":
        return { ...s, version: row.version };
      case "history":
        return (
          await sql(
            "SELECT data FROM revisions WHERE uid=? AND draft=? AND revision<? ORDER BY revision DESC LIMIT 30",
            uid,
            a.id,
            get(a.id).revision,
          ).all()
        ).results.map((x) => JSON.parse(x.data));
      case "resume_preview":
        return {
          url: origin + "/?draft=" + a.id + "&revision=" + a.revision,
          draft: project(await at(a.id, a.revision)),
        };
      case "folder_save":
        save(s.folders);
        break;
      case "template_save":
        save(s.templates);
        break;
      case "fact_save":
        save(s.facts);
        {
          const f = a.id ? find(s.facts, a.id) : s.facts.at(-1);
          f.revision = (f.revision || 0) + 1;
        }
        break;
      case "draft_save": {
        find(s.folders, a.folderId);
        const data = createDraft({ ...a, id: a.id || uuid() });
        if (!a.id) s.drafts.push(data);
        else {
          const d = current();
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
        const d = await at(a.id, a.revision);
        s.drafts.push(
          forkDraft(
            { ...d, folderId: get(a.id).folderId },
            { id: uuid(), name: a.name },
          ),
        );
        break;
      }
      case "restore": {
        const d = current(),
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
        const d = current();
        d.slug = a.slug;
        d.publishedRevision = a.slug ? d.revision : null;
        break;
      }
      case "remove": {
        const list = s[a.collection],
          item = find(list, a.id);
        if (item.slug) throw Error("Unpublish first");
        if (
          a.collection === "folders" &&
          s.drafts.some((d) => d.folderId === a.id)
        )
          throw Error("Empty the folder first");
        list.splice(list.indexOf(item), 1);
        break;
      }
      case "block_id":
      case "block_get":
      case "block_propose": {
        const target = key === "block_id" ? a : parseReference(a.reference);
        const d = get(target.id);
        const published = target.state === "published";
        if (published && (!d.slug || d.publishedRevision !== target.revision))
          throw Error("This publication is no longer current");
        const snapshot = await at(target.id, target.revision);
        const { node } = selectNode(snapshot, target.nodeId);
        const reference = blockReference(snapshot, node.id, target.state);
        if (key === "block_id") return { reference };
        if (key === "block_get")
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
        if (d.revision !== target.revision)
          throw Error(
            "Revision conflict. Copy the current block ID or fork the referenced revision.",
          );
        const proposal = proposePatch(selectNode(d, node.id), a.edits);
        s.requests.push({
          id: uuid(),
          draftId: d.id,
          revision: d.revision,
          nodeId: node.id,
          instruction: a.instruction,
          proposal,
          reference,
        });
        break;
      }
      case "send_ai": {
        const d = current();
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
        const r = find(s.requests, a.requestId),
          d = get(r.draftId),
          selection = selectNode(d, r.nodeId);
        if (key === "selection_propose") {
          if (r.proposal) throw Error("Proposal already awaiting review");
          r.proposal = proposePatch(selection, a.edits);
        } else {
          if (a.accept) replace(d, acceptPatch(d, selection, r.proposal));
          s.requests.splice(s.requests.indexOf(r), 1);
        }
        break;
      }
      case "draft_compare":
      case "draft_merge": {
        const d = current(),
          src = get(a.sourceId);
        if (src.origin?.draftId !== d.id || src.revision !== a.sourceRevision)
          throw Error("Expected current direct fork");
        const base = await at(d.id, src.origin.revision);
        if (key === "draft_compare") return compareDrafts(base, d, src);
        const result = mergeDrafts(base, d, src, {
          ...a,
          baseRevision: d.revision,
        });
        if (result.conflicts.length)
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
    const write = await sql(
      "UPDATE workspaces SET version=version+1,data=? WHERE uid=? AND version=?",
      json,
      uid,
      row.version,
    )
      .run()
      .catch((e) => {
        throw Error(
          String(e).includes("UNIQUE") ? "Path already taken" : "Save failed",
        );
      });
    if (!write.meta.changes) throw Error("Workspace changed, retry");
    return { ...s, version: row.version + 1 };
  };
}
