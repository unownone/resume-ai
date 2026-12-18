from PIL import Image,ImageDraw,ImageFont
from functools import lru_cache
import os
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
W='#ffffff'; I='#172c29'; S='#536663'; B='#dbe2df'; G='#006b58'; L='#e4f4ed'; C='#edf1ef'; M='#f6f8f7'
def start(w,h,col=W):
 global im,d
 im=Image.new('RGB',(w*2,h*2),col);d=ImageDraw.Draw(im)
def box(x,y,w,h,c=W,r=0,b=None):
 d.rounded_rectangle((x*2,y*2,(x+w)*2,(y+h)*2),r*2,fill=c,outline=b,width=2)
def line(x,y,w,c=B):box(x,y,w,0.6,c)
@lru_cache(None)
def font(sz,weight):
 f=ImageFont.truetype(os.environ['INSTRUMENT_SANS'],sz*2);f.set_variation_by_axes([100,weight]);return f
def t(x,y,s,z=16,b=480,c=I,a='l'):
 d.text((x*2,y*2),s,fill=c,font=font(z,b),anchor=a+'m')
def btn(x,y,w,label,primary=False,h=40):
 box(x,y,w,h,G if primary else W,8,G if primary else B);t(x+w/2,y+h/2,label,15,610,W if primary else I,'m')
def dots(x,y):
 for i in range(2):
  for j in range(3):box(x+i*5,y+j*5,2.3,2.3,'#71847e',1)
def chevron(x,y,up=0):
 s=-1 if up else 1
 d.line([(2*x-9,2*y-4*s),(2*x,2*y+5*s),(2*x+9,2*y-4*s)],fill=S,width=3)
def save(name):
 im.resize((im.width//2,im.height//2),Image.Resampling.LANCZOS).save(name+'.png')
start(576,815)
t(41,60,'Sam Rivera',35,680)
t(42,100,'Product designer',17,610,G)
t(42,128,'London, UK    /    sam@example.com    /    sam.example.com',13,500,S)
line(42,155,492,I)
def sec(y,s):t(42,y,s,18,670,G)
def para(y,ss):
 for i,s in enumerate(ss):t(42,y+i*19,s,14,460)
def job(y,s,date):
 t(42,y,s,15,660);t(534,y,date,13,520,S,'r')
sec(185,'Profile')
para(214,['I design tools for teams who manage complex services. My work combines','field research, prototyping and accessible design systems.'])
sec(285,'Experience')
job(319,'Senior product designer, Alder','2022 – Present')
para(348,['Redesigned the intake flow for a care network, cutting the time needed','to register a patient from nine minutes to six.'])
para(401,['Worked with nurses and engineers to test forms on shared tablets','across four clinics.'])
job(472,'Product designer, Wren','2019 – 2022')
para(501,['Built a shared library of accessible forms and navigation patterns.','Partnered with three product teams to replace duplicated components.'])
sec(577,'Education')
job(611,'BA, Interaction Design','2015 – 2019')
para(638,['Northbridge College of Art'])
sec(698,'Skills')
para(729,['Service design, usability testing, information architecture, prototyping,','design systems, Figma, HTML and CSS.'])
paper=im
start(1440,1000,C)
box(0,0,1440,75,W);line(0,74,1440)
t(28,37,'resume.ai',23,700,G);t(170,37,'Design roles',16,530,S);t(286,37,'/',16,400,S);t(310,37,'Alder · Senior designer',17,660);chevron(506,38)
t(886,37,'Saved   ·   Rev 18',15,510,S);btn(1050,17,114,'New variation');btn(1176,17,115,'Export PDF');btn(1303,17,109,'Publish',True)
box(0,75,245,925,M);box(244,75,1,925,B);box(245,75,442,925,W)
t(24,115,'Workspace',16,650)
for i,label in enumerate(['Resumes','Knowledge base','Templates','Agent access']):
 y=163+i*45
 if not i:box(14,y-19,216,39,L,8)
 t(32,y,label,16,610 if not i else 500,G if not i else S)
line(24,343,196)
t(24,382,'Design roles',17,650);t(214,382,'+',22,490,S,'r')
for i,label in enumerate(['Base resume','Alder · Senior designer','Wren · Design systems']):
 y=430+62*i
 if i==1:box(14,y-19,216,56,W,7,B);box(14,y-9,3,37,G,1)
 t(29,y,label,16,620 if i==1 else 500,G if i==1 else I)
 t(29,y+21,['Private','Editing  ·  Private','Published'][i],13,510,S)
line(24,913,196);box(25,938,36,36,I,18);t(43,956,'SR',14,630,W,'m');t(74,956,'Sam Rivera',16,620)
for x,label in [(274,'Content'),(372,'Design'),(461,'History')]:t(x,112,label,16,610,G if x==274 else S)
line(245,144,442);box(274,142,62,2,G)
t(655,112,'Undo',15,550,G,'r')
def block(y,label,on=False,h=56):
 box(269,y,394,h,W,9,'#89b4a9' if on else B);dots(287,y+22);t(311,y+28,label,17,620);chevron(636,y+28,on)
block(170,'Contact details');block(238,'Profile');block(306,'Experience',True,397)
line(288,361,355)
t(289,391,'Senior product designer, Alder',16,630);t(289,417,'2022 – Present',14,500,S)
box(288,444,355,110,M,6,'#84a99e')
for i,s in enumerate(['Redesigned the intake flow for a care','network, cutting the time needed to','register a patient from nine minutes to six.']):t(301,469+26*i,s,16)
t(290,582,'Add to knowledge base',15,610,G);t(640,582,'Insert fact',15,610,G,'r')
line(290,608,350);t(290,634,'Product designer, Wren',16,570);chevron(629,634);t(290,675,'+  Add role',15,620,G)
block(716,'Education');block(784,'Skills');btn(269,856,394,'+  Add section')
t(775,114,'A4   /   1 page',16,570);t(920,114,'Fits on one page',15,580,G)
t(1260,114,'–      73%      +',17,600,S,'m')
box(779,157,578,816,'#d7dddb',1);box(775,152,578,817,B);im.paste(paper,(776*2,153*2))
save('editor')
start(1416,944,C)
for i,l in enumerate(['Folder','Quick edit','MCP preview']):
 x=38+i*452; t(x,42,l,23,650);box(x,83,434,820,W,16,B)
def head(x,name,back):
 t(x+26,119,back,16,600,G);t(x+26,179,name,26,650);line(x,216,434)
head(38,'Design roles','‹   All folders')
btn(320,100,124,'+  New draft',True)
for i,name in enumerate(['Alder · Senior designer','Wren · Design systems','Base resume']):
 y=251+i*145
 im.paste(paper.resize((130,184),Image.Resampling.LANCZOS),(130,y*2));box(65,y,65,92,None,2,B)
 t(150,y+17,name,18,640);t(150,y+47,['Private   ·   Rev 18','Published   ·   Rev 9','Private   ·   Rev 12'][i],15,500,S)
 t(150,y+78,'Open',15,600,G);t(224,y+78,'New variation',15,600,G);t(442,y+15,'···',19,700,S,'r')
 line(66,y+117,377)
t(66,840,'Knowledge base',16,610,G);t(416,840,'Settings',16,610,G,'r')
head(490,'Alder · Senior designer','‹   Design roles')
t(516,250,'Experience',18,620);t(895,250,'Rev 18',15,510,S,'r')
t(516,295,'Senior product designer, Alder',16,560)
box(516,320,382,155,M,8,G)
for i,s in enumerate(['Redesigned the intake flow for a care','network, cutting the time needed to','register a patient from nine minutes','to six.']):t(531,347+29*i,s,18)
box(577,422,1,23,G)
t(516,507,'Add to knowledge base',16,610,G)
btn(516,552,125,'Cancel');btn(653,552,245,'Save change',True)
box(491,623,432,263,C)
for i,row in enumerate(['QWERTYUIOP','ASDFGHJKL','ZXCVBNM']):
 for j,c in enumerate(row):
  x=707-len(row)*21+42*j;box(x+2,637+i*58,37,49,W,6);t(x+20,661+i*58,c,18,510,I,'m')
box(587,812,240,48,W,6);t(707,836,'space',15,540,S,'m')
box(818,812,98,48,I,6);t(867,836,'Done',15,540,W,'m')
head(942,'Alder · Senior designer','Private draft    /    Rev 18')
t(968,247,'A4   ·   1 page',15,550,S);t(1348,247,'–      Fit      +',16,620,G,'r')
box(958,275,402,520,C,7)
im.paste(paper.resize((684,968),Image.Resampling.LANCZOS),(1980,586))
btn(968,822,179,'Open editor');btn(1159,822,190,'Export PDF',True)
save('companion')
