const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function resolveCardView(preference,smallScreen){
  return ['compact','expanded'].includes(preference)?preference:smallScreen?'expanded':'compact';
}

export function groupOwnedAbilities(cards,classes,sourceFilter=''){
  const classOrder=new Map(classes.map((c,i)=>[c.record.classId,i])),groups=new Map();
  for(const [index,card]of cards.entries()){
    const sources=card.sources.filter(s=>!sourceFilter||s.kind===sourceFilter||s.kind+':'+s.id===sourceFilter);
    const source=sources.filter(s=>s.kind==='class').sort((a,b)=>(classOrder.get(a.id)??999)-(classOrder.get(b.id)??999)||(a.level||0)-(b.level||0))[0]||sources[0];
    const kind=source?.kind||'other',key=kind==='class'?'class:'+source.id:kind;
    if(!groups.has(key))groups.set(key,{key,kind,label:kind==='class'?source.name:kind==='race'?'Race & sub-race':kind==='breakthrough'?'Breakthroughs':'Other abilities',classRecord:kind==='class'?classes.find(c=>c.record.classId===source.id):null,order:kind==='race'?0:kind==='class'?1+(classOrder.get(source.id)??999):kind==='breakthrough'?10001:10002,entries:[]});
    groups.get(key).entries.push({card,level:source?.level||0,index});
  }
  return [...groups.values()].sort((a,b)=>a.order-b.order).map(({entries,...group})=>({...group,cards:entries.sort((a,b)=>a.level-b.level||a.index-b.index).map(e=>e.card)}));
}

// costsHtml is extracted only from the manual's trusted, generated preview HTML.
export function compactAbilityCard(card,costsHtml=''){
  const r=card.record;
  return `<a href="${esc(r.url)}" class="viewer-compact-link${r.previewHtml?' ability-preview-link':''}"${r.previewHtml?` data-ability-preview="${esc(r.previewHtml)}"`:''}><h3>${esc(r.name)}</h3><div class="viewer-compact-facts">${r.range?`<span class="viewer-compact-range">${esc(r.range)}</span>`:''}${costsHtml}</div></a>`;
}

export function compactAbilityKeywords(record) {
  const keywords = String(record.keywords || '').split(',')
    .map(keyword => keyword.trim())
    .filter(keyword => keyword && keyword !== '-');
  if (!keywords.length) return '';
  return `<div class="viewer-compact-keywords"><span>Keywords</span>${keywords.map(keyword => `<span class="viewer-keyword-badge">${esc(keyword)}</span>`).join('')}</div>`;
}
