import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, Checkbox, Input, Label, NativeSelect, NativeSelectOption, Textarea } from "@unownone/destiny";
import { useId, useState } from "react";
import { proposeReviewCriteria, reviewDimensions, type ReviewCriterion, type ReviewDimension, type ReviewLens } from "./hosted-review-api.ts";

const MAX_CANDIDATES=128;
export function useReviewLensSetup() {
  const [text,setText]=useState("");
  const [criteria,setCriteria]=useState<ReviewCriterion[]>([]);
  const [selected,setSelected]=useState<Set<string>>(new Set());
  const [expanded,setExpanded]=useState("");
  function edit(value:string) {
    const next=proposeReviewCriteria(value);
    setText(value);setCriteria(next);
    setSelected(new Set(next.length<=32?next.map(c=>c.id):[]));
    setExpanded(next.length>32&&next.length<=MAX_CANDIDATES?"criteria":"");
  }
  function choose(id:string,checked:boolean) {
    setSelected(prev=>{const next=new Set(prev);if(checked)next.add(id);else next.delete(id);return next});
  }
  function dimension(id:string,value:ReviewDimension) {
    setCriteria(prev=>prev.map(c=>c.id===id?{...c,dimension:value}:c));
  }
  const chosen=criteria.filter(c=>selected.has(c.id));
  const hasJob=!!text.trim();
  const tooMany=criteria.length>MAX_CANDIDATES;
  const valid=!hasJob||(!tooMany&&chosen.length>0&&chosen.length<=32);
  const job=():ReviewLens|undefined=>hasJob?{confirmed:true,text,criteria:chosen}:undefined;
  return {text,criteria,selected,expanded,setExpanded,edit,choose,dimension,valid,job,hasJob,tooMany};
}
export function ReviewLensFields({setup,disabled=false}:{setup:ReturnType<typeof useReviewLensSetup>;disabled?:boolean}) {
  const id=useId();
  const [search,setSearch]=useState("");
  const visible=setup.criteria.filter(c=>setup.text.slice(c.start,c.end).toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="job-review-fields">
    <Label htmlFor={id}>Job description (optional)</Label>
    <Textarea id={id} rows={4} maxLength={50000} placeholder="Paste a job description for a match score" disabled={disabled} value={setup.text} onChange={e=>setup.edit(e.currentTarget.value)}/>
    {setup.hasJob&&setup.tooMany&&<p role="status">Too many candidate lines. Shorten the job description to the relevant requirements and responsibilities.</p>}
    {setup.hasJob&&!setup.tooMany&&<>
      <Accordion type="single" collapsible value={setup.expanded} onValueChange={setup.setExpanded}>
        <AccordionItem value="criteria">
          <AccordionTrigger>Job criteria · {setup.selected.size} selected</AccordionTrigger>
          <AccordionContent>
            <div className="job-review-criteria">
              {setup.criteria.length>8&&<Input type="search" aria-label="Find a criterion" placeholder="Find a criterion" value={search} onChange={e=>setSearch(e.currentTarget.value)}/>}
              {visible.map(c=><div className="job-review-hosted-criterion" key={c.id}>
                <Label className="job-review-criterion"><Checkbox disabled={disabled||(!setup.selected.has(c.id)&&setup.selected.size>=32)} checked={setup.selected.has(c.id)} onCheckedChange={v=>setup.choose(c.id,v===true)}/>{setup.text.slice(c.start,c.end)}</Label>
                <NativeSelect disabled={disabled} aria-label="Criterion dimension" value={c.dimension} onChange={e=>setup.dimension(c.id,e.currentTarget.value as ReviewDimension)}>{Object.entries(reviewDimensions).map(([key,label])=><NativeSelectOption value={key} key={key}>{label}</NativeSelectOption>)}</NativeSelect>
              </div>)}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {!setup.valid&&<small role="status">Select 1–32 exact job criteria to review, or clear the description for quality only.</small>}
      {setup.valid&&<small>Review confirms the selected source criteria.</small>}
    </>}
  </div>;
}
