// Run in a disposable directory with the dependencies and bundle in browser.md.
import puppeteer from 'puppeteer-core'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
const server=createServer(async(req,res)=>{
 const path=resolve('.'+new URL(req.url,'http://localhost').pathname)
 if(!['node_modules','tstex/bundles/minimal'].some(root=>path.startsWith(resolve(root)+'/'))){
 res.setHeader('Content-Type','text/html');res.end('<canvas></canvas>');return
 }
 try {
 const data=await readFile(path)
 res.setHeader('Content-Type',path.endsWith('js')?'text/javascript':'application/octet-stream')
 res.end(data)
 }catch{res.writeHead(404).end()}
})
await new Promise(done=>server.listen(0,'127.0.0.1',done))
let browser
try{
browser=await puppeteer.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:process.argv.slice(2)})
console.log(await browser.version())
const page=await browser.newPage()
page.on('pageerror',e=>console.error(e.message))
await page.goto('http://127.0.0.1:'+server.address().port)
console.log(await page.evaluate(async()=>{
 const start=performance.now()
 const {createTeX}=await import('/node_modules/@lsd-cat/tstex/dist/index.js')
 const viewer=await import('/node_modules/pdfjs-dist/build/pdf.mjs')
 viewer.GlobalWorkerOptions.workerSrc='/node_modules/pdfjs-dist/build/pdf.worker.mjs'
 const tex=createTeX({texmf:location.origin+'/tstex/bundles/minimal/',cache:'persistent'})
 const times=[]
 const worker=new viewer.PDFWorker()
 for(let i=0;i<=30;i++){
 const source=String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[margin=17mm]{geometry}
\pagestyle{empty}
\begin{document}
{\Huge Sam Rivera}\hfill Product Designer
\section*{Profile}
I design accessible services with healthcare teams. Draft ${i}.
\section*{Experience}
${['Alder','Wren','Studio'].map((company,j)=>String.raw`
\noindent\textbf{Product Designer, ${company}}\hfill ${2022-3*j} -- ${2025-3*j}
\begin{itemize}
\item Redesigned patient registration with nurses to reduce the time spent filling out intake forms.
\item Created a shared library of accessible forms and navigation patterns.
\end{itemize}`).join('\n')}
\section*{Education}
Interaction Design, Northbridge College of Art
\section*{Skills}
Service design, usability testing, prototyping, HTML, CSS.
\end{document}`
 const t=i?performance.now():start
 const {pdf,log}=await tex.compile({files:{'main.tex':source},main:'main.tex',runs:1})
 if(!pdf)throw Error(log.slice(-600))
 const compiled=performance.now()
 const doc=await viewer.getDocument({data:pdf,worker}).promise
 if(doc.numPages!==1)throw Error('Unexpected pagination')
 const p=await doc.getPage(1),viewport=p.getViewport({scale:1.33})
 const canvas=document.querySelector('canvas')
 canvas.width=viewport.width;canvas.height=viewport.height
 await p.render({canvasContext:canvas.getContext('2d'),viewport}).promise
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
 times.push([compiled-t,performance.now()-t].map(Math.round))
 await doc.destroy()
 }
 worker.destroy();tex.dispose()
 return {first:times.shift(),warm:times}
}))
}finally{await browser?.close();server.close()}
