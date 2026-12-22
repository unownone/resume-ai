import "@unownone/destiny/style.css";
import { Button, Input, Label } from "@unownone/destiny";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TransferDialog, TransferFileTile, TransferFinding, TransferFormatPicker, TransferPaper, TransferSteps, TransferSummary, type TransferState } from "./TransferUI.tsx";

const states: readonly TransferState[] = ["loading","empty","warning","blocked","retry","success"];
const steps = ["Choose file","Review findings","Create editable draft"];
function Demo() {
  const [open,setOpen] = useState(false);
  const [state,setState] = useState<TransferState>("warning");
  const [format,setFormat] = useState("pdf");
  const current = state === "empty" ? 0 : state === "success" ? 2 : 1;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  return <main className={`destiny${dark ? " dark" : ""}`}>
    {states.map((item) => <Button key={item} type="button" onClick={() => { setState(item); setOpen(true); }}>Show {item}</Button>)}
    <TransferDialog open={open} onClose={() => setOpen(false)} title="Import a resume" stage={steps[current]} state={state} appearance={{dark}}
      preview={<TransferPaper working={state === "loading"}>{state === "empty" ? "No page to preview" : <><strong>Sam Sample</strong><p>Independent software engineer</p><hr/><p>Experience and education</p></>}</TransferPaper>}
      actions={<><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="button" disabled={state === "blocked" || state === "empty" || state === "loading"} onClick={() => setState(state === "retry" ? "loading" : "success")}>{state === "retry" ? "Retry import" : "Continue to editable draft"}</Button></>}>
      <TransferSteps labels={steps} current={current}/>
      {state !== "empty" && <TransferFileTile name="really-long-filename-without-a-natural-break-for-an-import-review-on-a-phone.pdf" detail="Synthetic PDF · 3 pages"/>}
      {state === "warning" && ["Heading font","Portrait image","Accent font"].map((asset) => <TransferFinding key={asset} title={asset} severity="warning">Missing source asset</TransferFinding>)}
      {state === "blocked" && <TransferFinding severity="blocked" title="Unsupported file">Choose a PDF or an editable project archive.</TransferFinding>}
      {state === "warning" && <Label>Substitution note <Input placeholder="Check keyboard accessibility" /></Label>}
      <TransferFormatPicker value={format} options={[{value:"pdf",label:"PDF document"},{value:"tex",label:"Editable LaTeX project with accompanying assets"}]} onChange={setFormat}/>
      <TransferSummary items={[{label:"Pages",value:state === "empty" ? "None" : "3"}]}/>
    </TransferDialog>
  </main>;
}
createRoot(document.getElementById("transfer-example")!).render(<Demo />);
