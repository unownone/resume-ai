"""Validate generated editable DOCX parts and native paragraph structure.
This does not establish full XSD conformance or a successful Microsoft Word open.
Requires python-docx, invokes no external service.
"""
import json, posixpath, sys, zipfile
import xml.etree.ElementTree as ET
from pathlib import PurePosixPath
from urllib.parse import urlsplit
from docx import Document
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
A='http://schemas.openxmlformats.org/drawingml/2006/main'
CT='http://schemas.openxmlformats.org/package/2006/content-types'
REL='http://schemas.openxmlformats.org/package/2006/relationships'
ns={'w':W,'r':R,'a':A}; attr=lambda prefix,key:'{'+ns[prefix]+'}'+key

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
  doc=parsed['word/document.xml']; body=doc.find('w:body',ns); assert body is not None and len(body)>1 and body[-1].tag=='{'+W+'}sectPr'; assert all(x.tag=='{'+W+'}p' for x in body[:-1]),'Native direct paragraphs only'
  assert not doc.findall('.//w:txbxContent',ns) and not doc.findall('.//w:pict',ns) and not doc.findall('.//w:tbl',ns)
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
  assert not native.tables and len(native.paragraphs)==len(body)-1 and len(native.inline_shapes)==len(iids)
  return {'file':str(path),'paragraphs':len(native.paragraphs),'inlineImages':len(native.inline_shapes),'hyperlinks':len(hids),'numbering':numbering,'paperPt':[(round(s.page_width.pt,2),round(s.page_height.pt,2)) for s in native.sections],'packageParts':len(parts),'validation':'OOXML package/XML/relationship/numbering and python-docx parser checks, NOT Microsoft Word or full XSD/schema conformance'}
assert len(sys.argv)>1,'Pass generated DOCX filename(s)'
print(json.dumps([inspect(p) for p in sys.argv[1:]],ensure_ascii=False,indent=2))
