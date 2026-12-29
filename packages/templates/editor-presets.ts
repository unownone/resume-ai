import { layouts } from "./index.ts";
import { presets } from "../../server/seed.ts";
import { publicTemplateStyles, filterPublicTemplates, templateFacets, type PublicTemplateCandidate } from "./public-catalog.ts";
import type { PublishedTemplate } from "./published-catalog.ts";
import editorPreviewAssets from "./editor-preview-assets.json" with { type: "json" };

type CardDetails = Pick<PublicTemplateCandidate, "slug"|"title"|"description"|"stages"|"types"|"layout"|"style"|"roleLabel">;
export type EditorPresetVariant = { id: string; name: string; color: string };
export type EditorPresetFamily = CardDetails & {
  variants: EditorPresetVariant[];
  representativeId: string;
  preview: { url: string; sha256: string; width: number; height: number };
  verified: boolean;
};
type EditorPreview = EditorPresetFamily["preview"];
// Editor-only thumbnails are byte-addressed captures of the same fictional
// samples, not validated downloadable artifacts. Verified families reuse
// their manifest preview; these assets never advertise a download format.
const editorOnly = editorPreviewAssets as Record<string,EditorPreview>;
export function editorPresetFamilies(published: readonly PublishedTemplate[]): EditorPresetFamily[] {
  const bySlug=new Map(published.map(t=>[t.slug,t]));
  return publicTemplateStyles.map(c=>{
    const layout=c.design.layout;
    if(!layout||!layouts[layout])throw Error("Unknown editor preset family "+c.slug);
    const family=layouts[layout].family;
    // The three original Studio/Editorial/Compact seeds have no explicit
    // layout and use the ordinary single-column flow in the editor.
    const variants=presets.filter(p=>(p.design.layout?layouts[p.design.layout]?.family:"single")===family)
      .map(p=>({id:p.id,name:p.name,color:p.design.color}));
    const representativeId="preset-"+layout;
    if(!variants.some(v=>v.id===representativeId))throw Error("Missing representative preset "+c.slug);
    const verified=bySlug.get(c.slug),preview=verified?.preview[0]??editorOnly[c.slug];
    if(!preview)throw Error("Missing fictional editor preview "+c.slug);
    return {slug:c.slug,title:c.title,description:c.description,stages:c.stages,types:c.types,layout:c.layout,
      style:c.style,roleLabel:c.roleLabel,variants,representativeId,preview,verified:!!verified};
  });
}
export function editorPresetHref(id:string):string {
  if(!presets.some(p=>p.id===id))throw Error("Unknown built-in editor preset");
  return "/resumes/new?preset="+encodeURIComponent(id);
}
export function filterEditorPresetFamilies(items:readonly EditorPresetFamily[],query:string,selected:readonly string[],verifiedOnly=false):EditorPresetFamily[] {
  const normalized=query.trim().toLocaleLowerCase("en");
  return items.filter(t=>(!verifiedOnly||t.verified)&&
    [t.title,t.description,t.layout,t.style,t.roleLabel,...t.stages,...t.types,...t.variants.flatMap(v=>[v.name,v.id])]
      .join(" ").toLocaleLowerCase("en").includes(normalized)&&templateFacets.every(f=>{
        const active=f.values.filter(v=>selected.includes(v));
        const vals=Array.isArray(t[f.key])?t[f.key]:[t[f.key]];
        return !active.length||active.some(v=>(vals as readonly string[]).includes(v));
      }));
}

export type VerifiedCollection="all"|"styles"|"examples";
export function filterVerifiedDownloads(templates:readonly PublishedTemplate[],families:readonly EditorPresetFamily[],query:string,selected:readonly string[],collection:VerifiedCollection="all"):PublishedTemplate[]{
  // Style searches retain every role/color alias of their grouped editor
  // presets. Fictional role examples have their own authored content and
  // metadata, never multiply existing structural preset families.
  const styles=new Set(filterEditorPresetFamilies(families,query,selected,true).map(f=>f.slug));
  const examples=new Set(filterPublicTemplates(templates.filter(t=>!!t.exampleOf),query,selected).map(t=>t.slug));
  return templates.filter(t=>t.exampleOf?collection!=="styles"&&examples.has(t.slug):collection!=="examples"&&styles.has(t.slug));
}
