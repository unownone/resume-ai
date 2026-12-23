"""Validate generated editable DOCX parts and native paragraph structure.
This does not establish full XSD conformance or a successful Microsoft Word open.
Requires python-docx, invokes no external service.
"""
import json, posixpath, re, sys, zipfile
import xml.etree.ElementTree as ET
from pathlib import PurePosixPath
from urllib.parse import urlsplit
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
A='http://schemas.openxmlformats.org/drawingml/2006/main'
CT='http://schemas.openxmlformats.org/package/2006/content-types'
REL='http://schemas.openxmlformats.org/package/2006/relationships'
ns={'w':W,'r':R,'a':A}; attr=lambda prefix,key:'{'+ns[prefix]+'}'+key

def w(tag): return '{'+W+'}'+tag

def exact_children(node, names):
 assert [x.tag for x in node]==[w(name) for name in names],f'Unexpected native panel structure: {node.tag}'

def exact_attrs(node, attrs):
 assert node.attrib=={attr('w',key):str(value) for key,value in attrs.items()},f'Unexpected native panel properties: {node.tag}'

def dxa(node,lo,hi):
 assert node is not None
 raw=node.attrib.get(attr('w','w'),'')
 assert re.fullmatch(r'[0-9]{1,5}',raw)
 value=int(raw)
 assert lo<=value<=hi
 exact_attrs(node,{'w':value,'type':'dxa'})
 assert len(node)==0
 return value

def padding(node,maximum):
 exact_children(node,['top','left','bottom','right'])
 exact_attrs(node,{})
 values=[dxa(x,0,maximum) for x in node]
 return values

def editable_panel(table):
 """Accept only the bounded native one-cell inline region writer structure.
 A generic table, floating layout, hidden raster, merged/nested cell or
 forced row height remains rejected. Returns canonical editable paragraphs.
 """
 exact_attrs(table,{})
 exact_children(table,['tblPr','tblGrid','tr'])
 props,grid,row=table
 exact_attrs(props,{})
 exact_children(props,['tblW','tblInd','tblBorders','tblLayout','tblCellMar'])
 width=dxa(props[0],720,12240)
 indentation=dxa(props[1],0,480)
 exact_attrs(props[2],{})
 exact_children(props[2],['top','left','bottom','right','insideH','insideV'])
 for border in props[2]:
  exact_attrs(border,{'val':'nil'});assert len(border)==0
 exact_attrs(props[3],{'type':'fixed'});assert len(props[3])==0
 assert padding(props[4],0)==[0,0,0,0]
 exact_attrs(grid,{});exact_children(grid,['gridCol'])
 exact_attrs(grid[0],{'w':width});assert len(grid[0])==0
 exact_attrs(row,{});exact_children(row,['tc'])
 cell=row[0];exact_attrs(cell,{})
 assert len(cell)>=2 and cell[0].tag==w('tcPr') and all(p.tag==w('p') for p in cell[1:])
 pr=cell[0];exact_attrs(pr,{})
 exact_children(pr,['tcW','shd','tcMar'])
 assert dxa(pr[0],width,width)==width
 fill=pr[1].attrib.get(attr('w','fill'),'')
 assert re.fullmatch(r'[0-9A-Fa-f]{6}',fill)
 exact_attrs(pr[1],{'val':'clear','color':'auto','fill':fill});assert len(pr[1])==0
 top,left,bottom,right=padding(pr[2],480)
 # Each padding edge is bounded to 24pt; horizontal padding combined
 # <=24pt (one-twip rounding tolerance is the writer's legal quantization).
 assert left+right<=481 and width-left-right>=480
 # Align the panel outer edge by exactly its cell leading padding.
 # Zero is valid only when leading padding is zero; no arbitrary offset.
 assert indentation==left
 assert not table.findall('.//w:sectPr',ns) and not table.findall('.//w:drawing',ns)
 assert not table.findall('.//w:tbl',ns) and not table.findall('.//w:trHeight',ns)
 assert not table.findall('.//w:tblpPr',ns) and not table.findall('.//w:txbxContent',ns)
 assert all(not p.findall('.//w:br[@w:type="column"]',ns) and not p.findall('.//w:br[@w:type="page"]',ns) for p in cell[1:])
 # Only editable text/hyperlink runs under native paragraph formatting.
 # A cell cannot hide text in content controls, alternate markup, objects
 # or arbitrary alternate content.
 for paragraph in cell[1:]:
  assert all(x.tag in (w('pPr'),w('r'),w('hyperlink')) for x in paragraph)
  for child in paragraph:
   if child.tag==w('hyperlink'):
    assert all(run.tag==w('r') for run in child) and xml_text(child).strip(), 'Empty or noneditable panel hyperlink'
   for run in ([child] if child.tag==w('r') else list(child) if child.tag==w('hyperlink') else []):
    assert all(part.tag in (w('rPr'),w('t'),w('tab'),w('br')) for part in run)
 assert all(xml_text(p).strip() for p in cell[1:]),'Panel contains a missing or empty editable paragraph'
 assert all(not table.findall('.//w:'+tag,ns) for tag in ('vanish','specVanish','webHidden','object','altChunk','sdt'))
 return list(cell[1:]),width

def xml_text(node):
 """Visible native text only, including hyperlinks, tabs and line breaks."""
 result=[]
 for child in node:
  runs=([child] if child.tag==w('r') else list(child) if child.tag==w('hyperlink') else [])
  for run in runs:
   for item in run:
    if item.tag==w('t'):result.append(item.text or '')
    elif item.tag==w('tab'):result.append('\t')
    elif item.tag==w('br') and item.attrib.get(attr('w','type'),'textWrapping')=='textWrapping':result.append('\n')
 return ''.join(result)

def panel_spacer(node):
 """Positive normal-flow empty paragraph immediately before a native panel.
 Exact height is safe here: there are no glyphs, fields, drawings, marks or
 content to clip; arbitrary offsets and hidden content are not accepted.
 """
 if node.tag!=w('p') or node.attrib or len(node)!=1 or node[0].tag!=w('pPr') or node[0].attrib or len(node[0])!=1:return False
 spacing=node[0][0]
 if spacing.tag!=w('spacing') or len(spacing):return False
 value=spacing.attrib.get(attr('w','line'),'')
 if not re.fullmatch(r'[0-9]{1,4}',value) or not 1<=int(value)<=1600:return False
 return spacing.attrib=={attr('w','before'):'0',attr('w','after'):'0',attr('w','line'):value,attr('w','lineRule'):'exact'}

def canonical_paragraphs(body):
 """One inline panel per supported native left-first column section."""
 paragraphs=[];tables=0
 for i,node in enumerate(body[:-1]):
  if node.tag==w('p'):
   paragraphs.append(node);continue
  assert node.tag==w('tbl'),'Native paragraphs or reviewed one-cell panels only'
  cells,width=editable_panel(node);tables+=1
  # Panel must be the first body item of its two-column section, with
  # the native column break at the start of the next real right paragraph.
  start=i-1 if i>0 and panel_spacer(body[i-1]) else i
  assert start==0 or body[start-1].find('w:pPr/w:sectPr',ns) is not None
  assert i+1<len(body)-1 and body[i+1].tag==w('p')
  following=body[i+1]
  runs=[x for x in following if x.tag!=w('pPr')]
  assert runs and runs[0].tag==w('r') and len(runs[0])==1
  assert runs[0][0].tag==w('br') and runs[0][0].attrib=={attr('w','type'):'column'}
  section=None
  for other in body[i+1:]:
   assert other.tag!=w('tbl'),'Only one panel in a reviewed column section'
   section=other if other.tag==w('sectPr') else other.find('w:pPr/w:sectPr',ns)
   if section is not None:break
  assert section is not None
  cols=section.find('w:cols',ns)
  assert cols is not None and cols.attrib.get(attr('w','num'))=='2' and cols.attrib.get(attr('w','equalWidth'))=='0'
  exact_children(cols,['col','col'])
  assert cols[0].attrib.get(attr('w','w'))==str(width)
  paragraphs.extend(cells)
 assert tables<=12
 return paragraphs,tables

def inspect(path):
 with zipfile.ZipFile(path) as z:
  names=z.namelist(); parts=set(names)
  assert not z.testzip() and len(parts)==len(names)
  assert all(not n.startswith('/') and '\\' not in n and '..' not in PurePosixPath(n).parts for n in names)
  parsed={n:ET.fromstring(z.read(n)) for n in names if n.endswith(('.xml','.rels'))}
  ct=parsed['[Content_Types].xml']; defaults={x.attrib['Extension']:x.attrib['ContentType'] for x in ct.findall('{'+CT+'}Default')}; overrides={x.attrib['PartName'].lstrip('/'):x.attrib['ContentType'] for x in ct.findall('{'+CT+'}Override')}
  assert all(n in parts for n in overrides)
  assert all(n=='[Content_Types].xml' or n in overrides or n.rsplit('.',1)[-1] in defaults for n in names)
  assert overrides['word/document.xml']=='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
  relations={}
  for n,root in parsed.items():
   if not n.endswith('.rels'): continue
   assert root.tag=='{'+REL+'}Relationships'
   base='' if n=='_rels/.rels' else posixpath.dirname(posixpath.dirname(n))
   entries={}
   for rel in root:
    assert rel.tag=='{'+REL+'}Relationship'; rid=rel.attrib['Id']; assert rid not in entries
    t=rel.attrib['Target']; typ=rel.attrib['Type']; mode=rel.attrib.get('TargetMode','Internal')
    if mode=='External':
     u=urlsplit(t);assert typ==R+'/hyperlink' and u.scheme in ('https','http','mailto','tel') and not u.username and not u.password
    else:
     assert mode=='Internal' and not t.startswith('/') and '\\' not in t
     assert posixpath.normpath(posixpath.join(base,t)) in parts,(n,t)
    entries[rid]=(typ,t,mode)
   relations[n]=entries
  assert sum(typ==R+'/officeDocument' and t=='word/document.xml' for typ,t,mode in relations['_rels/.rels'].values())==1
  doc=parsed['word/document.xml']; body=doc.find('w:body',ns); assert body is not None and len(body)>1 and body[-1].tag==w('sectPr')
  expected_paragraphs,table_count=canonical_paragraphs(body)
  assert not doc.findall('.//w:txbxContent',ns) and not doc.findall('.//w:pict',ns) and len(doc.findall('.//w:tbl',ns))==table_count
  dr=relations['word/_rels/document.xml.rels']; hids=[x.attrib[attr('r','id')] for x in doc.findall('.//w:hyperlink',ns)]; iids=[x.attrib[attr('r','embed')] for x in doc.findall('.//a:blip',ns)]
  assert set(hids)=={rid for rid,(typ,_,_) in dr.items() if typ==R+'/hyperlink'}
  assert set(iids)=={rid for rid,(typ,_,_) in dr.items() if typ==R+'/image'}
  assert all(dr[rid][2]=='External' for rid in hids) and all(dr[rid][2]=='Internal' for rid in iids)
  styles={x.attrib[attr('w','styleId')]:x for x in parsed['word/styles.xml'].findall('w:style',ns)}
  assert all(x.attrib[attr('w','val')] in styles for x in doc.findall('.//w:pStyle',ns))
  numbering=[]
  for x in doc.findall('.//w:numPr',ns): numbering.append((x.find('w:numId',ns).attrib[attr('w','val')],x.find('w:ilvl',ns).attrib[attr('w','val')]))
  if numbering:
   num=parsed['word/numbering.xml'];abstract={x.attrib[attr('w','abstractNumId')]:{l.attrib[attr('w','ilvl')] for l in x.findall('w:lvl',ns)} for x in num.findall('w:abstractNum',ns)}
   ids={x.attrib[attr('w','numId')]:x.find('w:abstractNumId',ns).attrib[attr('w','val')] for x in num.findall('w:num',ns)}
   for numId,lvl in numbering:assert numId in ids and ids[numId] in abstract and lvl in abstract[ids[numId]],(numId,lvl)
   assert set(ids)=={numId for numId,lvl in numbering},'No unused numbering relationship'
  else: assert 'word/numbering.xml' not in parts
  native=Document(path)
  blocks=list(native.iter_inner_content())
  assert len(blocks)==len(body)-1 and len(native.tables)==table_count and len(native.inline_shapes)==len(iids)
  native_paragraphs=[]
  for block,node in zip(blocks,body[:-1]):
   if node.tag==w('p'):
    assert isinstance(block,Paragraph);native_paragraphs.append(block)
   else:
    assert isinstance(block,Table) and len(block.rows)==1 and len(block.rows[0].cells)==1
    cell=block.rows[0].cells[0]
    assert not cell.tables
    native_paragraphs.extend(cell.paragraphs)
  assert len(native_paragraphs)==len(expected_paragraphs)
  for para,source in zip(native_paragraphs,expected_paragraphs):
   assert para.text==xml_text(source),'Native parser lost or changed editable paragraph text'
   expected_links=[(dr[link.attrib[attr('r','id')]][1],xml_text(link)) for link in source.findall('w:hyperlink',ns)]
   # xml_text on a hyperlink itself accepts its direct w:r children.
   assert [(link.address,link.text) for link in para.hyperlinks]==expected_links,'Native parser lost or changed editable hyperlink'
  assert sum(len(p.hyperlinks) for p in native_paragraphs)==len(hids)
  return {'file':str(path),'paragraphs':len(native_paragraphs),'editablePanels':table_count,'inlineImages':len(native.inline_shapes),'hyperlinks':len(hids),'numbering':numbering,'paperPt':[(round(s.page_width.pt,2),round(s.page_height.pt,2)) for s in native.sections],'packageParts':len(parts),'validation':'OOXML package/XML/relationship/numbering and python-docx parser checks, NOT Microsoft Word or full XSD/schema conformance'}
if __name__=='__main__':
 assert len(sys.argv)>1,'Pass generated DOCX filename(s)'
 print(json.dumps([inspect(p) for p in sys.argv[1:]],ensure_ascii=False,indent=2))
