// Supplemental measurements. Only used on our synthetic local fixtures.
export async function inspectText(page) {
  return page.evaluate(() => {
    const boxes = [], collisions = []
    const root = document.querySelector('dialog[open]') ?? document.body
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node; (node = nodes.nextNode());) {
      const el = node.parentElement
      if (!el || el.closest('script,style,noscript,svg,option,textarea,[hidden]') || !node.textContent.trim()) continue
      if (!el.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue
      const range = new Range()
      range.setStart(node, node.textContent.search(/\S/))
      range.setEnd(node, node.textContent.trimEnd().length)
      for (const rect of range.getClientRects()) {
        let {left,top,right,bottom} = rect
        for (let a=el;a && a!==document.body;a=a.parentElement) {
          const style = getComputedStyle(a)
          if(style.overflowX==='visible' && style.overflowY==='visible') continue
          const b=a.getBoundingClientRect()
          if(style.overflowX!=='visible') {left=Math.max(left,b.left);right=Math.min(right,b.right)}
          if(style.overflowY!=='visible') {top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom)}
        }
        if(right-left<2 || bottom-top<2)continue
        boxes.push({el,left,right,top,bottom})
      }
    }
    boxes.sort((a,b)=>a.top-b.top)
    const label=b=>b.el.localName+'.'+[...b.el.classList].slice(0,2).join('.')+'@'+Math.round(b.left)+','+Math.round(b.top)
    for(let i=0;i<boxes.length;i++) {
      const a=boxes[i]
      for(let j=i+1;j<boxes.length && boxes[j].top<a.bottom-1;j++){
        const b=boxes[j]
        const dx=Math.min(a.right,b.right)-Math.max(a.left,b.left)
        const dy=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)
        if(dx>1 && dy>1 && a.el!==b.el) collisions.push([label(a),label(b),+dx.toFixed(2),+dy.toFixed(2)])
      }
    }
    return {fragments:boxes.length,collisions}
  })
}
