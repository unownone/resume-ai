"""Create original local fixtures for decorations, backgrounds and image geometry."""
import argparse, base64, io, json, pathlib
from PIL import Image, ImageDraw

p=argparse.ArgumentParser();p.add_argument("out",type=pathlib.Path);a=p.parse_args()
# Deliberately asymmetric to catch stretching, flipping and crop errors.
image=Image.new("RGB",(120,120),"#397e90")
draw=ImageDraw.Draw(image)
draw.rectangle((60,0,119,119),fill="#d97735")
draw.ellipse((40,35,80,75),fill="#f4deb1")
buf=io.BytesIO();image.save(buf,format="JPEG",quality=94,subsampling=0)
photo="data:image/jpeg;base64,"+base64.b64encode(buf.getvalue()).decode()
base={"font":"Inter","size":10,"gap":7,"margin":9,"color":"#286c55","align":"left","paper":"A4"}
for key, layout, kind, include in (
    ("banner-photo","creative","banner",True), ("colored-panel","elegant","panel",False),
    ("paper-motif","crest","paper",False), ("edge-photo","modern","edge",True),
    ("no-image-monogram","creative","banner-monogram",False), ("colored-heading-band","contemporary","band",False),
):
    d=a.out/key;d.mkdir(parents=True,exist_ok=True)
    marks=[
      {"text":"Bold proof","bold":True},{"text":" · "},{"text":"Italic proof","italic":True},{"text":" · "},
      {"text":"Underline proof","underline":True},{"text":" · "},{"text":"Strike proof","strike":True},
    ]
    nodes=[
      {"id":"visual-name","type":"header","text":"Avery Sample"},
      {"id":"visual-contact","type":"contact","text":"Public portfolio","richText":[{"text":"Public portfolio","href":"https://example.com/portfolio"}]},
      {"id":"visual-work","type":"section","text":"Experience","children":[
          {"id":"visual-role","type":"role","text":"Engineer","dates":"2019–2024"},
          {"id":"visual-repeat-link","type":"paragraph","text":"Portfolio in experience","richText":[{"text":"Portfolio in experience","href":"https://example.com/portfolio"}]},
          {"id":"visual-marks","type":"paragraph","text":"".join(m["text"] for m in marks),"richText":marks},
          {"id":"visual-decorated-block","type":"paragraph","text":"Block decorated","typography":{"underline":True,"strike":True}},
      ]},
      {"id":"visual-skills","type":"section","text":"Skills","children":[{"id":"visual-side","type":"paragraph","text":"Readable sidebar text"}]},
    ]
    (d/"import.json").write_text(json.dumps({"name":"Visual smoke "+key,"design":dict(base,layout=layout),"children":nodes,**({"photo":photo} if include else {})}))
    (d/"decoration-meta.json").write_text(json.dumps(dict(kind=kind,photo=include)))
