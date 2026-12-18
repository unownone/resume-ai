"""Run with the same INSTRUMENT_SANS path as proofs.py. Regenerates both rounds."""
import proofs as p
from PIL import Image, ImageDraw
from pathlib import Path

# Keep the print preview untouched while translating interface colors.
def theme(rgb):
    replace = dict(zip([p.W,p.I,p.S,p.B,p.G,p.L,p.C,p.M,'#d7dddb','#89b4a9','#84a99e'],
                       ['#172624','#edf6f3','#afc3be','#334844','#76e5bd','#203f37','#0b1615','#111f1e','#0b1615','#539c86','#539c86']))
    return replace.get(rgb,rgb)
W,I,S,B,G,L,C,M=[theme(c) for c in (p.W,p.I,p.S,p.B,p.G,p.L,p.C,p.M)]
def t(x,y,s,z=16,b=480,c=I,a='l'):
    p.d.text((x*2,y*2),s,fill=c,font=p.font(z,b),anchor=a+'m')
def btn(x,y,w,label,on=False):
    p.box(x,y,w,40,G if on else W,8,G if on else B)
    t(x+w/2,y+20,label,15,610,C if on else I,'m')
def divider(x,y,w):p.line(x,y,w,B)
def nav():
    p.box(0,0,1440,75,W); divider(0,74,1440)
    t(28,37,'resume.ai',23,700,G);t(170,37,'Resumes',16,530,S);t(261,37,'/',16,400,S);t(285,37,'Design roles',17,660)
    p.box(0,75,245,925,M);p.box(244,75,1,925,B)
    t(24,115,'Workspace',16,650)
    for i,label in enumerate(['Resumes','Knowledge base','Templates','Agent access']):
        y=163+i*45
        if not i:p.box(14,y-19,216,39,L,8)
        t(32,y,label,16,610 if not i else 500,G if not i else S)
    divider(24,343,196)
    t(24,383,'Folders',17,650);t(214,383,'+',22,490,G,'r')
    for i,(label,n) in enumerate([('Design roles',3),('Consulting',2),('Teaching',1)]):
        y=434+i*46
        if not i:p.box(14,y-20,216,40,L,7)
        t(32,y,label,16,610 if not i else 510,G if not i else I);t(210,y,str(n),15,500,S,'r')
    divider(24,913,196);p.box(25,938,36,36,I,18);t(43,956,'SR',14,630,W,'m');t(74,956,'Sam Rivera',16,620)

p.start(1440,1000,C)
nav()
t(406,37,'/',16,400,S);t(427,37,'Alder · Senior designer',17,660)
t(886,37,'Saved   ·   Rev 18',15,510,S);btn(1050,17,114,'Fork resume');btn(1176,17,115,'Export PDF');btn(1303,17,109,'Publish',True)
p.box(245,75,442,925,W)
for x,label in [(274,'Content'),(372,'Design'),(461,'History')]:t(x,112,label,16,610,G if x==274 else S)
divider(245,144,442);p.box(274,142,62,2,G);t(655,112,'Undo',15,550,G,'r')
def block(y,label,on=False,h=56):
    p.box(269,y,394,h,W,9,'#549d87' if on else B);p.dots(287,y+22);t(311,y+28,label,17,620)
    s=-1 if on else 1
    p.d.line([(1263,2*y+56-4*s),(1272,2*y+56+5*s),(1281,2*y+56-4*s)],fill=S,width=3)
block(170,'Contact details');block(238,'Profile');block(306,'Experience',True,486)
divider(288,361,355)
t(289,391,'Senior product designer, Alder',16,630);t(289,417,'2022 – Present',14,500,S)
p.box(288,444,355,110,M,6,G)
for i,s in enumerate(['Redesigned the intake flow for a care','network, cutting the time needed to','register a patient from nine minutes to six.']):
    p.box(299,458+26*i,p.font(16,480).getlength(s)/2+5,23,'#245844',2)
    t(301,469+26*i,s,16)
t(290,582,'One bullet selected',15,610,G);btn(515,562,128,'Send to AI',True)
t(290,629,'Only this text goes to your connected agent.',15,500,S)
t(290,669,'Add to knowledge base',15,610,G);t(640,669,'Insert fact',15,610,G,'r')
divider(290,694,350);t(290,720,'Product designer, Wren',16,570);t(290,761,'+  Add role',15,620,G)
block(805,'Education');block(873,'Skills');btn(269,944,394,'+  Add section')
t(775,114,'A4   /   1 page',16,570);t(920,114,'Fits on one page',15,580,G)
t(1260,114,'–      73%      +',17,600,S,'m')
p.im.paste(p.paper,(776*2,153*2))
p.box(804,489,3,46,p.G)
p.save('editor-dark')

p.start(1440,1000,W);nav()
btn(1214,17,190,'+  New folder')
t(303,152,'Design roles',38,660);t(304,204,'3 resumes    /    1 published',17,500,S)
btn(1083,137,130,'Folder settings');btn(1227,137,152,'+  New draft',True)
p.box(303,261,485,46,M,7,B);t(321,284,'Search this folder',16,480,S)
t(1373,284,'Last edited first',16,570,G,'r')
for x,label in [(304,'Resume'),(812,'Visibility'),(1028,'Last edited')]:t(x,369,label,15,550,S)
divider(304,396,1075)
for i,(label,state,rev,when) in enumerate([('Alder · Senior designer','Private',18,'2 minutes ago'),('Wren · Design systems','Published',9,'Yesterday'),('Base resume','Private',12,'Friday')]):
    y=421+i*160
    p.im.paste(p.paper.resize((152,216),Image.Resampling.LANCZOS),(608,y*2))
    t(407,y+35,label,22,620);t(407,y+75,'Rev '+str(rev)+'   ·   A4   ·   1 page',16,480,S)
    t(812,y+54,state,16,600,G if i==1 else I);t(1028,y+54,when,16,520,S)
    btn(1192,y+34,128,'Fork resume');t(1364,y+54,'···',22,650,I,'m')
    divider(304,y+134,1075)
p.save('folders')

p.start(1376,890,C)
for x,label in [(50,'Private preview link'),(704,'Inline PNG')]:
    t(x,65,label,29,650);p.box(x,120,620,713,W,14,B)
    t(x+34,174,'Alder · Senior designer',23,640)
    t(x+34,216,'Private draft   /   Rev 18   /   A4   /   1 page',16,510,S)
    divider(x+34,251,552)
t(84,300,'Your resume fits on one page.',20,610)
t(84,353,'Open the full-size preview in your browser.',17,490,S)
t(84,382,'Sign in to view this revision.',17,490,S)
btn(84,427,195,'Open private preview',True)
t(84,739,'Prefer to stay in chat?',17,570)
t(84,781,'Ask for a page image',16,600,G)
p.box(737,270,554,474,C,7)
p.im.paste(p.paper.resize((632,894),Image.Resampling.LANCZOS),(1712,568))
t(738,787,'Page 1 of 1',16,550,S);t(1290,787,'Open private preview',16,610,G,'r')
p.save('mcp-previews')
