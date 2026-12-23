"""Compare independent source PDF with exact saved preview, never export PDF."""
import argparse,json,pathlib,re,unicodedata
from PIL import Image, ImageChops
import fitz
p=argparse.ArgumentParser();p.add_argument('folder',type=pathlib.Path);p.add_argument('--assert-parity',action='store_true');args=p.parse_args()
def norm(s):return re.sub(r'[\s\u2022]','',unicodedata.normalize('NFC',s))
report=[]
for directory in sorted(args.folder.iterdir()):
 if not directory.is_dir() or not (directory/'source.pdf').exists():continue
 source=fitz.open(directory/'source.pdf');preview=json.loads((directory/'preview.json').read_text());fixture=json.loads((directory/'fixture.json').read_text());assert preview['revision']==fixture['revision']
 source_text=''.join(page.get_text() for page in source);preview_text=''.join(page['renderedText'] for page in preview['pages']);source_links={link['uri'] for page in source for link in page.get_links() if 'uri'in link};preview_links={a['href'] for page in preview['pages'] for b in page['blocks'] for a in b['links'] if a['href']}
 rows=[]
 for i in range(max(len(source),len(preview['pages']))):
  row={'page':i+1,'changedPercent':None}
  if i<len(source) and i<len(preview['pages']):
   im=source[i].get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False);a=Image.frombytes('RGB',(im.width,im.height),im.samples);b=Image.open(directory/f'preview-{i+1}.png').convert('RGB');row.update(sourceRaster=a.size,previewRaster=b.size,sourceSizePt=tuple(source[i].rect)[2:],previewSizePt=preview['pages'][i]['size'])
   if a.size==b.size:
    diff=ImageChops.difference(a,b);r,g,bl=diff.split();h=ImageChops.lighter(ImageChops.lighter(r,g),bl).histogram();row['changedPercent']=100*sum(h[1:])/(a.width*a.height);diff.save(directory/f'diff-{i+1}.png')
  rows.append(row)
 result={'id':directory.name,'revision':fixture['revision'],'sourcePages':len(source),'previewPages':len(preview['pages']),'orderedTextExact':norm(source_text)==norm(preview_text),'missingLinks':sorted(source_links-preview_links),'unexpectedLinks':sorted(preview_links-source_links),'comparisons':rows}
 result['strictPass']=len(source)==len(preview['pages']) and result['orderedTextExact'] and not result['missingLinks'] and not result['unexpectedLinks'] and all(row['changedPercent'] is not None and row['changedPercent']<10 and all(abs(a-b)<0.1 for a,b in zip(row['sourceSizePt'],row['previewSizePt'])) for row in rows)
 report.append(result)
assert len(report)>=2,'Need both independent fixture PDFs'
(args.folder/'source-preview-results.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
if args.assert_parity:assert all(c['strictPass'] for c in report),'Source→preview fidelity gate failed'
