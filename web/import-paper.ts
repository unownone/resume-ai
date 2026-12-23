import type {PaperSize} from "../packages/domain/types.ts";
export function uniformPdfPaper(pages:readonly {widthPt:number;heightPt:number;rotation:number}[]):PaperSize|undefined {
 const sizes=[["Letter",612,792],["A4",210*72/25.4,297*72/25.4]] as const;
 return pages.length ? sizes.find(([,w,h])=>pages.every(p=>p.rotation===0&&Math.abs(p.widthPt-w)<.2&&Math.abs(p.heightPt-h)<.2))?.[0] : undefined;
}
