// Run on a dedicated local/CI native Word-compatible environment. No network or personal data.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { encodeResumeDocx, inspectResumeDocx } from "../packages/word/export.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import { wordNativeFixture } from "../test/fixtures/word-resume.mjs";

const out=process.argv[2]?resolve(process.argv[2]):mkdtempSync(join(tmpdir(),"resume-docx-native-"));
mkdirSync(out,{recursive:true});
const invoke=(program,args)=>{
  const result=spawnSync(program,args,{encoding:"utf8",timeout:60_000,env:{...process.env,XDG_CACHE_HOME:join(out,"cache")}});
  if(result.error||result.status!==0) throw Error(`${program} failed: ${result.error??result.stderr??result.stdout}`);
  return (result.stdout??"")+(result.stderr??"");
};
const selection={format:"docx",sectionIds:["work","education","skills"],includeContact:false,includeLinks:true,includeImages:true};
const {draft}=selectResumeExport(wordNativeFixture,selection);
const generated=encodeResumeDocx(draft);
assert.deepEqual(inspectResumeDocx(draft),generated.warnings);
const original=join(out,"original.docx"),edited=join(out,"edited.docx");
writeFileSync(original,generated.bytes);
// Edit the real native paragraph in the OPC package, while copying all original parts; subsequent paragraphs remain untouched.
// Python stdlib is enough to validate ZIP CRCs, XML well-formedness, internal targets and source structure.
invoke(process.env.PYTHON??"python3",["-c",String.raw`
import sys, zipfile, xml.etree.ElementTree as ET, posixpath
source, dest = sys.argv[1:]
w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
r='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
ns={'w': w,'r':r}
with zipfile.ZipFile(source) as z:
    assert not z.testzip()
    assert len(z.namelist()) == len(set(z.namelist()))
    for n in z.namelist():
        if n.endswith(('xml','rels')): ET.fromstring(z.read(n))
    d=ET.fromstring(z.read('word/document.xml'))
    rels=ET.fromstring(z.read('word/_rels/document.xml.rels'))
    for rel in rels:
        target=rel.attrib['Target']
        if rel.attrib.get('TargetMode')=='External':
            assert rel.attrib['Type'].endswith('/hyperlink') and target=='https://example.org/docs?a=1&b=2'
        else: assert posixpath.normpath(posixpath.join('word',target)) in z.namelist()
    assert len([rel for rel in rels if rel.attrib.get('TargetMode')=='External'])==1
    assert not d.findall('.//w:txbxContent',ns)
    assert not d.findall('.//w:pict',ns)
    assert len(d.findall('.//w:drawing',ns))==1
    assert len(d.findall('.//w:hyperlink',ns))==1
    assert len(d.findall('.//w:hyperlink/w:r',ns))==2
    counts=[el.attrib['{'+w+'}val'] for el in d.findall('.//w:numPr/w:numId',ns)]
    assert counts==['1','1','2'],counts
    styles=[el.attrib['{'+w+'}val'] for el in d.findall('.//w:pStyle',ns)]
    assert styles.count('Heading3')==2,styles
    assert len(d.findall('.//w:pageBreakBefore',ns))==1
    serialized=z.read('word/document.xml')
    assert serialized.count(b'Jan 2024')==1
    for secret in [b'alex@example.invalid',b'EXCLUDED SECTION',b'NEVER EXPORT HIDDEN',b'example.invalid/excluded',b'PRIVATE-FIXTURE']:
        assert not any(secret in z.read(n) for n in z.namelist())
    before=b'Early paragraph makes the document editable.'
    assert serialized.count(before)==1
    expanded=('Early paragraph expanded. '+('Real editable text should push following content down. '*22)).encode('utf-8')
    with zipfile.ZipFile(dest,'w') as edited:
        for n in z.namelist():
            edited.writestr(n,serialized.replace(before,expanded) if n=='word/document.xml' else z.read(n))
`,original,edited]);
for (const file of [original,edited]) {
  const result=invoke(process.env.SOFFICE??"soffice",[`-env:UserInstallation=${pathToFileURL(join(out,"office-profile")).href}`,"--headless","--convert-to","pdf","--outdir",out,file]);
  assert.doesNotMatch(result,/repair|corrupt|error/i);
}
const report={engine:invoke(process.env.SOFFICE??"soffice",["--version"]).trim(),warnings:generated.warnings,files:{}};
for(const name of ["original","edited"]){
  const pdf=join(out,name+".pdf"),info=invoke("pdfinfo",[pdf]);
  assert.match(info,/Pages:\s+2\b/); // both variants remain a two-page resume
  assert.match(info,/Page size:\s+595\S* x 841\S* pts \(A4\)/);
  invoke("pdftotext",["-layout",pdf,join(out,name+".txt")]);
  const content=readFileSync(join(out,name+".txt"),"utf8");
  assert.match(content,/1\.\s+First item/);assert.match(content,/2\.\s+Second item/);assert.match(content,/1\.\s+Restarted item/);
  assert.ok(content.indexOf("Fictional Systems")<content.indexOf("Platform Engineer"));
  assert.ok(content.indexOf("Platform Engineer")<content.indexOf("Associate Engineer"));
  assert.equal(content.match(/Jan 2024/g)?.length,1);
  assert.match(content,/Education[\s\S]*Fictional Institute/);
  assert.match(invoke("pdfimages",["-list",pdf]),/image\s+24\s+32/);
  const fonts=invoke("pdffonts",[pdf]);
  assert.match(fonts,/LiberationSans-Bold/);assert.match(fonts,/LiberationSerif-Italic/);
  assert.match(invoke("pdfinfo",["-url",pdf]),/https:\/\/example\.org\/docs\?a=1&b=2/);
  invoke("pdftotext",["-bbox",pdf,join(out,name+".html")]);
  invoke("pdftoppm",["-r","96","-png",pdf,join(out,name)]);
}
const geometry=invoke(process.env.PYTHON??"python3",["-c",String.raw`
import sys, json, xml.etree.ElementTree as ET

def word(path, phrase):
    root=ET.parse(path).getroot()
    for i,p in enumerate(root.findall('.//{*}page'),1):
        for node in p.findall('.//{*}word'):
            if node.text == phrase: return {'page':i,'y':float(node.attrib['yMin']),'x':float(node.attrib['xMin']),'right':float(node.attrib['xMax'])}
    raise AssertionError(phrase)
a,b=sys.argv[1:]
witnessA=word(a,'REFLOW-WITNESS');witnessB=word(b,'REFLOW-WITNESS')
educationA=word(a,'Education');educationB=word(b,'Education')
assert witnessA['page']==witnessB['page']==1,(witnessA,witnessB)
assert witnessB['y']>=witnessA['y']+40,(witnessA,witnessB)
assert educationA['page']==educationB['page']==2,(educationA,educationB)
for path in [a,b]:
    date1=word(path,'Present');date2=word(path,'2022–2024')
    assert date1['page']==date2['page']==1 and abs(date1['right']-date2['right'])<=1.5,(date1,date2)
    assert abs(date1['right']-(595.28-12*72/25.4))<=1.5,date1
print(json.dumps({'before':witnessA,'after':witnessB,'deltaPt':round(witnessB['y']-witnessA['y'],2),'educationBefore':educationA,'educationAfter':educationB,'dateRightPt':word(a,'Present')['right']}))
`, join(out,"original.html"),join(out,"edited.html")]);
report.geometry=JSON.parse(geometry);
report.files={original:join(out,"original.pdf"),edited:join(out,"edited.pdf"),renders:["original-1.png","original-2.png","edited-1.png","edited-2.png"]};
writeFileSync(join(out,"report.json"),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));

// An independently editable list tree must preserve nested levels and the outer continuation.
const nestedFile=join(out,"nested.docx");
writeFileSync(nestedFile,encodeResumeDocx({design:{paper:"Letter",font:"Liberation Sans",size:11,margin:12},children:[
  {id:"title",type:"header",text:"Native List Levels"},
  {id:"outer-list",type:"list",text:"",listStyle:{marker:"decimal"},children:[
    {id:"outer-1",type:"bullet",text:"OUTER-FIRST",children:[
      {id:"inner-list",type:"list",text:"",children:[{id:"inner-1",type:"bullet",text:"INNER-FIRST"},{id:"inner-2",type:"bullet",text:"INNER-SECOND"}]}
    ]},{id:"outer-2",type:"bullet",text:"OUTER-SECOND"}
  ]}
]}).bytes);
const nestedConversion=invoke(process.env.SOFFICE??"soffice",[`-env:UserInstallation=${pathToFileURL(join(out,"office-profile")).href}`,"--headless","--convert-to","pdf","--outdir",out,nestedFile]);
assert.doesNotMatch(nestedConversion,/repair|corrupt|error/i);
const nestedPdf=join(out,"nested.pdf");
assert.match(invoke("pdfinfo",[nestedPdf]),/Pages:\s+1\b/);
assert.match(invoke("pdfinfo",[nestedPdf]),/Page size:\s+612 x 792 pts \(letter\)/i);
invoke("pdftotext",["-layout",nestedPdf,join(out,"nested.txt")]);
const nestedText=readFileSync(join(out,"nested.txt"),"utf8");
assert.match(nestedText,/1\.\s+OUTER-FIRST\s+1\.\s+INNER-FIRST\s+2\.\s+INNER-SECOND\s+2\.\s+OUTER-SECOND/);
invoke("pdftotext",["-bbox",nestedPdf,join(out,"nested.html")]);
const nestedGeometry=JSON.parse(invoke(process.env.PYTHON??"python3",["-c",String.raw`
import sys,json,xml.etree.ElementTree as ET
words={node.text:float(node.attrib['xMin']) for node in ET.parse(sys.argv[1]).getroot().findall('.//{*}word') if node.text in ['OUTER-FIRST','OUTER-SECOND','INNER-FIRST','INNER-SECOND']}
assert len(words)==4,words
assert abs(words['OUTER-FIRST']-words['OUTER-SECOND'])<1,words
assert abs(words['INNER-FIRST']-words['INNER-SECOND'])<1,words
assert words['INNER-FIRST']-words['OUTER-FIRST']>=15,words
print(json.dumps(words))
`,join(out,"nested.html")]));
invoke("pdftoppm",["-r","96","-png",nestedPdf,join(out,"nested")]);
report.nested={geometry:nestedGeometry,pdf:nestedPdf,render:"nested-1.png"};
writeFileSync(join(out,"report.json"),JSON.stringify(report,null,2));
console.log(JSON.stringify(report.nested,null,2));
