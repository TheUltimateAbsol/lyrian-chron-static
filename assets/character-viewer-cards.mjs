const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function resolveCardView(preference,smallScreen){
  return ['compact','expanded'].includes(preference)?preference:smallScreen?'expanded':'compact';
}

// costsHtml is extracted only from the manual's trusted, generated preview HTML.
export function compactAbilityCard(card,costsHtml=''){
  const r=card.record;
  return `<a href="${esc(r.url)}" class="viewer-compact-link${r.previewHtml?' ability-preview-link':''}"${r.previewHtml?` data-ability-preview="${esc(r.previewHtml)}"`:''}><h3>${esc(r.name)}</h3><div class="viewer-compact-facts">${r.range?`<span class="viewer-compact-range">${esc(r.range)}</span>`:''}${costsHtml}</div></a>`;
}
