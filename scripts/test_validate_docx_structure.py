"""Positive/negative synthetic native panel package controls; no renderer."""
import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

spec=importlib.util.spec_from_file_location("validate_docx",Path(__file__).with_name("validate-docx-structure.py"))
validator=importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)
W,R,CT,REL=validator.W,validator.R,validator.CT,validator.REL
PANEL=(
 '<w:tbl><w:tblPr><w:tblW w:w="2600" w:type="dxa"/><w:tblInd w:w="60" w:type="dxa"/>'
 '<w:tblBorders>'+''.join('<w:'+side+' w:val="nil"/>' for side in ('top','left','bottom','right','insideH','insideV'))+'</w:tblBorders>'
 '<w:tblLayout w:type="fixed"/><w:tblCellMar>'+''.join('<w:'+side+' w:w="0" w:type="dxa"/>' for side in ('top','left','bottom','right'))+'</w:tblCellMar></w:tblPr>'
 '<w:tblGrid><w:gridCol w:w="2600"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2600" w:type="dxa"/>'
 '<w:shd w:val="clear" w:color="auto" w:fill="E7F0F5"/><w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="60" w:type="dxa"/>'
 '<w:bottom w:w="0" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar></w:tcPr>'
 '<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t>Left editable</w:t></w:r></w:p>'
 '<w:p><w:hyperlink r:id="rId3"><w:r><w:t>Panel link</w:t></w:r></w:hyperlink></w:p></w:tc></w:tr></w:tbl>'
)
RIGHT='<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:br w:type="column"/></w:r><w:r><w:t>Right editable</w:t></w:r></w:p>'
SECTION='<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="907" w:right="907" w:bottom="907" w:left="907" w:header="0" w:footer="0" w:gutter="0"/><w:cols w:num="2" w:equalWidth="0" w:space="600"><w:col w:w="2600" w:space="600"/><w:col w:w="6892" w:space="0"/></w:cols></w:sectPr>'

def package(path,panel=PANEL,right=RIGHT,section=SECTION):
 entries={
  '[Content_Types].xml':f'<Types xmlns="{CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  '_rels/.rels':f'<Relationships xmlns="{REL}"><Relationship Id="rId1" Type="{R}/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/_rels/document.xml.rels':f'<Relationships xmlns="{REL}"><Relationship Id="rId1" Type="{R}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="{R}/hyperlink" Target="https://example.test/panel" TargetMode="External"/></Relationships>',
  'word/styles.xml':f'<w:styles xmlns:w="{W}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>',
  'word/document.xml':f'<w:document xmlns:w="{W}" xmlns:r="{R}"><w:body>{panel}{right}{section}</w:body></w:document>',
 }
 with zipfile.ZipFile(path,'w') as z:
  for filename,xml in entries.items():z.writestr(filename,xml)

class TestEditablePanel(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory()
  self.path=Path(self.tmp.name)/'fixture.docx'
 def tearDown(self):self.tmp.cleanup()
 def test_native_panel(self):
  package(self.path)
  report=validator.inspect(self.path)
  self.assertEqual(report['editablePanels'],1)
  self.assertEqual(report['paragraphs'],3)
  self.assertEqual(report['hyperlinks'],1)
  package(self.path,panel=PANEL.replace('<w:tblInd w:w="60"','<w:tblInd w:w="0"').replace('<w:left w:w="60"','<w:left w:w="0"'))
  self.assertEqual(validator.inspect(self.path)['editablePanels'],1)
 def test_reject_panel_mutations(self):
  variants=[
   PANEL.replace('</w:tc></w:tr>','</w:tc><w:tc><w:p/></w:tc></w:tr>'),
   PANEL.replace('<w:tr><w:tc>','<w:tr><w:trPr><w:trHeight w:val="200" w:hRule="exact"/></w:trPr><w:tc>'),
   PANEL.replace('<w:tblInd w:w="60"','<w:tblInd w:w="61"'),
   PANEL.replace('<w:tblInd w:w="60"','<w:tblInd w:w="0"'),
   PANEL.replace('<w:tblPr>','<w:tblPr><w:tblpPr w:tblpX="0"/>'),
   PANEL.replace('</w:tcPr>','</w:tcPr><w:tbl><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>'),
   PANEL.replace('<w:t>Left editable</w:t>','<w:drawing/>'),
   PANEL.replace('w:fill="E7F0F5"','w:fill="auto"'),
   PANEL.replace('<w:left w:w="60"','<w:left w:w="600"'),
   PANEL.replace('<w:t>Panel link</w:t>','<w:t></w:t>'),
   PANEL.replace('<w:t>Left editable</w:t>','<w:rPr><w:vanish/></w:rPr><w:t>Left editable</w:t>'),
   PANEL.replace('<w:p><w:hyperlink r:id="rId3"><w:r><w:t>Panel link</w:t></w:r></w:hyperlink></w:p>',''),
  ]
  for panel in variants:
   with self.subTest(panel=panel):
    package(self.path,panel=panel)
    with self.assertRaises(AssertionError):validator.inspect(self.path)
 def test_positive_empty_exterior_flow_and_reject_hidden_or_unbounded_offset(self):
  spacer='<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="220" w:lineRule="exact"/></w:pPr></w:p>'
  package(self.path,panel=spacer+PANEL)
  report=validator.inspect(self.path)
  self.assertEqual(report['paragraphs'],4)
  self.assertEqual(report['editablePanels'],1)
  for invalid in [spacer.replace('w:line="220"','w:line="1601"'),spacer.replace('w:lineRule="exact"','w:lineRule="auto"'),spacer.replace('</w:pPr></w:p>','</w:pPr><w:r><w:t>extra</w:t></w:r></w:p>')]:
   package(self.path,panel=invalid+PANEL)
   with self.assertRaises(AssertionError):validator.inspect(self.path)
 def test_reject_incompatible_section_or_missing_column_break(self):
  for right,section in [(RIGHT.replace('<w:r><w:br w:type="column"/></w:r>',''),SECTION),(RIGHT,SECTION.replace('w:w="2600" w:space="600"','w:w="2601" w:space="600"'))]:
   with self.subTest(right=right,section=section):
    package(self.path,right=right,section=section)
    with self.assertRaises(AssertionError):validator.inspect(self.path)

if __name__=='__main__':unittest.main()
