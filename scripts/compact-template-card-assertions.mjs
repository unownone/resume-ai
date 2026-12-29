import assert from "node:assert/strict";

/** Test the real public and embedded component, not the visual mock. Every
 * visible card must contain a full, unoccluded A4 preview and exactly two
 * independent keyboard-accessible controls, with quiet Paper depth. */
export async function assertCompactTemplateCards(page,{presets=false}={}){
  await page.locator(".tpl-card").first().waitFor();
  await page.mouse.move(1,1);
  await page.waitForFunction(()=>[...document.querySelectorAll(".tpl-card .tpl-thumbnail")].filter(i=>{const b=i.getBoundingClientRect();return b.top<innerHeight&&b.bottom>0}).every(i=>i.complete&&i.naturalWidth>0));
  const proof=await page.evaluate(({presets})=>{
    const grid=document.querySelector(".tpl-explore .tpl-gallery"),cards=[...grid.querySelectorAll(".tpl-card")];
    const width=innerWidth,errors=[];
    const expectedColumns=width<=650?1:width<=950?2:width<=1250?3:4;
    const columns=getComputedStyle(grid).gridTemplateColumns.split(" ").length;
    if(columns!==expectedColumns)errors.push("columns "+columns+" != "+expectedColumns);
    const visible=cards.filter(c=>c.getBoundingClientRect().top<innerHeight&&c.getBoundingClientRect().bottom>0);
    for(const c of cards){
      const main=c.querySelector(".tpl-card-main"),use=c.querySelector(".tpl-use-template"),image=c.querySelector(".tpl-thumbnail"),zone=c.querySelector(".tpl-preview-link"),heading=c.querySelector(".tpl-card-heading");
      const controls=[...c.querySelectorAll("a[href],button:not(:disabled)")];
      if(controls.length!==2||controls[0]!==main||controls[1]!==use)errors.push("duplicate/missing interactive controls");
      if(presets?main?.tagName!=="BUTTON":main?.tagName!=="A"||!main?.getAttribute("href")?.startsWith("/templates/"))errors.push("invalid detail/variant target");
      if(!main?.contains(image)||!main?.contains(heading)||!use?.getAttribute("href")?.startsWith("/resumes/new?")||!use?.textContent.includes("Use template")||!use?.getAttribute("aria-label")?.startsWith("Use template:"))errors.push("missing single card detail/Use action");
      const cs=getComputedStyle(c);
      const probe=document.createElement("span");probe.style.cssText="position:absolute;visibility:hidden;border:1px solid var(--border)";c.append(probe);const expectedBorder=getComputedStyle(probe).borderTopColor;probe.remove();
      if(cs.boxShadow!=="none"||cs.borderTopColor!==expectedBorder||cs.borderTopWidth!=="1px")errors.push("not a quiet Paper card: "+cs.boxShadow+" / "+cs.borderTopColor+" != "+expectedBorder);
      if(getComputedStyle(use).boxShadow!=="none"||getComputedStyle(use,"::after").boxShadow!=="none")errors.push("raised Use control");
      if(width<=650&&use.getBoundingClientRect().height<44)errors.push("Use target below 44px");
      if(matchMedia("(prefers-reduced-motion: reduce)").matches&&[c,main,image,use].some(el=>getComputedStyle(el).transitionDuration.split(",").some(v=>parseFloat(v)>0)))errors.push("motion not reduced");
      if(!visible.includes(c))continue;
      const b=image.getBoundingClientRect(),z=zone.getBoundingClientRect(),u=use.getBoundingClientRect(),m=c.getBoundingClientRect();
      if(image.naturalWidth===0||Math.abs(b.width/b.height-image.naturalWidth/image.naturalHeight)>.025||b.top<z.top-.5||b.bottom>z.bottom+.5||b.left<z.left-.5||b.right>z.right+.5)errors.push("cropped/distorted preview");
      if(width>650&&b.height<257||width>350&&width<=650&&b.height<164||width<=350&&b.height<150)errors.push("undersized A4 preview: "+b.height);
      if(m.left<-.5||m.right>innerWidth+.5||u.left<m.left||u.right>m.right||u.bottom>m.bottom+.5)errors.push("card/action overflow");
      if(width<=650){const tags=c.querySelector(".tpl-tags").getBoundingClientRect();if(tags.bottom>u.top+.5)errors.push("Use overlaps tags");}
    }
    const first=cards[0].querySelector(".tpl-thumbnail").getBoundingClientRect();
    return {width,columns,cards:cards.length,visible:visible.length,thumbnail:[first.width,first.height],errors};
  },{presets});
  assert.deepEqual(proof.errors,[],JSON.stringify(proof));
  return proof;
}
