import {MAIN,SUB} from './builder-engine.mjs';
import {CLAN_NAMES,COMBAT_STATS,fetchCharacterSheet,parseCSV,parseCore,resolveCharacter,normalizeName,matchNamed} from './character-sheet-model.mjs';
import {resolveCardView,compactAbilityCard,compactAbilityKeywords,groupOwnedAbilities} from './character-viewer-cards.mjs';
import {createViewerShareLink,parseViewerShareLink,sharedSheetPlan,sharedCharacterSelection,readMissingSharedSheets} from './character-viewer-share.mjs';

const root=document.querySelector('.character-viewer-page');
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STORAGE='lyrian-character-viewer-v1';
let data,characters=[],selected='',resolved,filterText='',filterSource='',busy=false;
let cardView='auto';
let pendingSharedLink=false;
let selectionRevision=0;
const smallScreen=matchMedia('(max-width: 600px)');
const ruleRequests=new Map();
let observer,renderVersion=0;
const status=message=>{$('viewer-status').textContent=message;};
function sharedProgress(completed,total,detail){
  const panel=$('viewer-loading');panel.hidden=!total;
  if(!total)return;
  $('viewer-loading-bar').max=total;$('viewer-loading-bar').value=completed;
  $('viewer-loading-count').textContent=`${completed} of ${total}`;
  $('viewer-loading-detail').textContent=detail;
}
const uid=()=>crypto.randomUUID();
const previewLink=(record,label=record.name)=>`<a href="${esc(record.url)}"${record.previewHtml?` class="ability-preview-link" data-ability-preview="${esc(record.previewHtml)}"`:''}>${esc(label)}</a>`;
const options=(items,chosen='',empty='Choose…')=>`<option value="">${esc(empty)}</option>${items.map(x=>`<option value="${esc(x.name)}"${x.name===chosen?' selected':''}>${esc(x.name)}</option>`).join('')}${chosen&&!items.some(x=>x.name===chosen)?`<option selected value="${esc(chosen)}">${esc(chosen)} (unmatched)</option>`:''}`;
const byName=items=>[...items].sort((a,b)=>a.name.localeCompare(b.name));
function persist(){
  try{localStorage.setItem(STORAGE,JSON.stringify({characters,selected,cardView}));$('viewer-storage-note').textContent='Saved in this browser';}
  catch{$('viewer-storage-note').textContent='Browser storage unavailable; keep this tab open';}
}
function restore(){
  try{
    const saved=JSON.parse(localStorage.getItem(STORAGE)||'null');
    if(Array.isArray(saved?.characters))characters=saved.characters.filter(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&Array.isArray(c.classes)&&c.stats&&Array.isArray(c.breakthroughs)).slice(0,50);
    selected=characters.some(c=>c.id===saved?.selected)?saved.selected:characters[0]?.id||'';
    cardView=['compact','expanded'].includes(saved?.cardView)?saved.cardView:'auto';
  }catch{status('Saved characters could not be read. You can import the sheets again.');}
}
const current=()=>characters.find(c=>c.id===selected);
function issueSummary(count, label) {
  return `${count} import ${label}${count === 1 ? '' : 's'}`;
}
function issueList(issues) {
  return issues.map(issue => `<li>${esc(issue)}</li>`).join('');
}
function showErrors(errors) {
  const notice = $('viewer-import-errors');
  notice.open = false;
  notice.hidden = !errors.length;
  $('viewer-import-error-summary').textContent = issueSummary(errors.length, 'error');
  $('viewer-import-error-list').innerHTML = issueList(errors);
}
function saveCharacter(facts,{select=true}={}){
  const old=characters.find(c=>facts.spreadsheetId&&c.spreadsheetId===facts.spreadsheetId);
  const item={...facts,id:old?.id||uid()};
  if(old)characters[characters.indexOf(old)]=item;else characters.push(item);
  if(select)selected=item.id;persist();
}
function classBadges(classes) {
  if (!classes.length) return '<small>No recognized classes</small>';
  const sortedClasses = [...classes].sort((a, b) => b.level - a.level);
  return `<span class="viewer-character-classes">${sortedClasses.map(({record, level}) => {
    const role = record.role1 || '';
    return `<small class="viewer-class-badge" data-role="${esc(normalizeName(role))}"${role ? ` title="${esc(role)}"` : ''}>${esc(record.name)} · Lv&nbsp;${esc(level)}</small>`;
  }).join('')}</span>`;
}
function library() {
  $('viewer-library').hidden = !characters.length;
  $('viewer-share').disabled = busy || !characters.some(c => c.sourceURL);
  $('viewer-clear').disabled = busy || !characters.length;
  $('viewer-share-output').hidden = true;
  let activeCharacter;
  $('viewer-characters').innerHTML = characters.map(character => {
    const details = resolveCharacter(character, data);
    const active = character.id === selected;
    if (active) activeCharacter = details;
    const ancestry = matchNamed(data.ancestries, character.subrace);
    const image = ancestry?.imageUrl || details.race?.imageUrl;
    const lineage = [character.race, character.subrace].filter(Boolean).join(' · ');
    return `<button type="button" class="viewer-character-choice" data-select-character="${esc(character.id)}" aria-pressed="${active}">
      ${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}
      <span class="viewer-character-label"><strong>${esc(character.name)}</strong><small>${esc(lineage)}</small>${classBadges(details.classes)}</span>
    </button>`;
  }).join('');
  return activeCharacter;
}
function statGroup(title,fields,values){return `<section class="viewer-stat-group"><h3>${title}</h3><dl>${fields.filter(f=>Object.hasOwn(values||{},f)).map(f=>`<dt>${esc(f)}</dt><dd>${esc(values[f])}${f==='Speed'?' ft':''}</dd>`).join('')||'<dt>Not reported</dt><dd>—</dd>'}</dl></section>`;}
function classEdit(row={name:'',level:1}){
  return `<div class="viewer-edit-row" data-class-row><label>Class<select name="class-name">${options(byName(data.classes),row.name)}</select></label><label>Level<select name="class-level">${[1,2,3,4,5,6,7,8].map(n=>`<option${n===row.level?' selected':''}>${n}</option>`).join('')}${!Number.isInteger(row.level)?'<option value="" selected>?</option>':''}</select></label><button type="button" data-remove-row aria-label="Remove class">×</button></div>`;
}
function btEdit(name=''){return `<div class="viewer-edit-row viewer-bt-row" data-bt-row><label>Breakthrough<select name="breakthrough-name">${options(byName(data.breakthroughs),name)}</select></label><button type="button" data-remove-row aria-label="Remove breakthrough">×</button></div>`;}
function review(f){
  return `<details class="viewer-review" id="viewer-review"><summary>Review import${f.localEdits?' · locally corrected':''}</summary><form id="viewer-review-form"><p class="viewer-note">Correct names or levels here if a custom layout could not be read. These changes affect this browser’s copy only. Refreshing the sheet replaces them. Stats remain as reported on Core.</p><div class="viewer-review-grid"><label>Character name<input name="name" maxlength="150" value="${esc(f.name)}" required></label><label>Primary race<select name="race">${options(byName(data.races),f.race)}</select></label><label>Sub-race<select name="subrace">${options(byName(data.ancestries),matchNamed(data.ancestries,f.subrace)?.name||'', 'No sub-race / use clan below')}</select></label><label>Demon clan<select name="clan"><option value="">No demon clan</option>${Object.entries(CLAN_NAMES).map(([key,name])=>`<option value="${key}"${normalizeName(f.subrace)===normalizeName(name)?' selected':''}>${esc(name)}</option>`).join('')}</select></label><label>Mixed House · second clan<select name="extra-clan"><option value="">No second clan</option>${Object.entries(CLAN_NAMES).map(([key,name])=>`<option value="${key}"${(f.extraClans||[]).some(x=>normalizeName(x)===normalizeName(name)||x===key)?' selected':''}>${esc(name)}</option>`).join('')}</select></label></div><h3>Class levels</h3><div id="viewer-edit-classes">${f.classes.map(classEdit).join('')}</div><button type="button" class="viewer-add-row" data-add-class>+ Class</button><h3>Breakthroughs</h3><div id="viewer-edit-breakthroughs">${f.breakthroughs.map(btEdit).join('')}</div><button type="button" class="viewer-add-row" data-add-breakthrough>+ Breakthrough</button><footer><button type="submit" class="viewer-primary">Apply local corrections</button></footer></form></details>`;
}
function render(){
  resolved=library();const f=current(),panel=$('viewer-character');panel.hidden=!f;
  if(!f){observer?.disconnect();panel.replaceChildren();return;}
  const r=resolved.race,a=resolved.ancestry;
  const lineage=[r?previewLink(r):esc(f.race),a?previewLink(a):esc(f.subrace)].filter(Boolean).join(' · ');
  const date=new Date(f.readAt),time=Number.isNaN(date.valueOf())?'Unknown':date.toLocaleString();
  panel.innerHTML=`<header class="viewer-character-heading"><div><h2>${esc(f.name)}</h2><p class="viewer-lineage">${lineage}</p><div class="viewer-character-meta">Read ${esc(time)}${f.localEdits?' · Local corrections applied':''} · Manual ${esc(data.version)}${f.spiritCore!==null?' · '+esc(f.spiritCore)+' SC':''}</div></div><div class="viewer-actions">${f.sourceURL?`<a href="${esc(f.sourceURL)}" target="_blank" rel="noopener noreferrer">Open sheet ↗</a><button type="button" data-refresh-character${busy?' disabled':''}>Refresh</button>`:''}<button type="button" data-remove-character>Remove</button></div></header>
  ${resolved.issues.length?`<details class="viewer-import-notice"><summary>${issueSummary(resolved.issues.length, 'warning')}</summary><ul>${issueList(resolved.issues)}</ul><p><a href="#viewer-review" data-open-review>Review this import</a></p></details>`:''}
  <div class="viewer-class-list">${resolved.classes.map(c=>previewLink(c.record,`${c.record.name} · L${c.level}`)+(c.inferred?`<small>from ${esc(c.origin)}</small>`:'')).join('')||'<p>No recognized class levels.</p>'}</div>
  <div class="viewer-stats">${statGroup('Main stats',MAIN,f.stats.main)}${statGroup('Sub-stats',SUB,f.stats.sub)}${statGroup('Combat',COMBAT_STATS,f.stats.combat)}</div><p class="viewer-note">Stats are the values reported on Core, including its equipment or conditional adjustments. They are not recalculated from classes. Missing fields are omitted.</p>
  ${review(f)}<div class="viewer-section-heading"><h2>Abilities</h2></div><div class="viewer-ability-tools"><label>Search owned abilities<input id="viewer-ability-search" type="search" placeholder="Name, keyword or rules text" value="${esc(filterText)}"></label><label>Source<select id="viewer-ability-source"><option value="">All sources</option><option value="race">Race &amp; sub-race</option><option value="class">Classes</option><option value="breakthrough">Breakthroughs</option>${resolved.classes.map(c=>`<option value="class:${esc(c.record.classId)}">${esc(c.record.name)}</option>`).join('')}</select></label><label>Ability view<select id="viewer-card-view"><option value="auto">Automatic</option><option value="compact">Compact</option><option value="expanded">Expanded</option></select><small>Automatic: compact desktop, expanded mobile.</small></label></div><p class="viewer-ability-count" id="viewer-ability-count" role="status"></p><div id="viewer-ability-deck" class="viewer-ability-deck class-detail-abilities"></div>`;
  $('viewer-ability-source').value=filterSource;if($('viewer-ability-source').value!==filterSource)filterSource='';
  $('viewer-card-view').value=cardView;
  renderDeck();
}
async function ruleHTML(url){
  if(!url?.startsWith('/assets/builder-rules/'))throw Error('Missing rules URL');
  if(!ruleRequests.has(url))ruleRequests.set(url,(async()=>{
    let cache;try{cache=await caches.open('lyrian-viewer-rules-'+data.version);}catch{}
    try{const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Rules unavailable');const html=await response.text();if(cache)void cache.put(url,new Response(html,{headers:{'Content-Type':'text/html'}})).catch(()=>{});return html;}
    catch(error){const cached=await cache?.match(url);if(cached)return cached.text();throw error;}
  })().catch(e=>{ruleRequests.delete(url);throw e;}));
  return ruleRequests.get(url);
}
let ruleQueue=[],activeLoads=0;
function queueRule(el,card,version){ruleQueue.push({el,card,version});pumpRules();}
function pumpRules(){
  while(activeLoads<4&&ruleQueue.length){
    const job=ruleQueue.shift();if(!job.el.isConnected||job.version!==renderVersion)continue;
    activeLoads++;void loadRule(job).finally(()=>{activeLoads--;pumpRules();});
  }
}
async function loadRule({el,card,version}){
  try{
    const html=await ruleHTML(card.record.rulesUrl);if(!el.isConnected||version!==renderVersion)return;
    const template=document.createElement('template');template.innerHTML=html;
    // Associated grants have their own resolved entries: render each ID once.
    const article=template.content.querySelector('article.ability-row');if(!article)throw Error('Rules card unavailable');
    const titleLink=article.querySelector('h3 a, h2 a');
    if(titleLink&&card.record.previewHtml){titleLink.classList.add('ability-preview-link');titleLink.dataset.abilityPreview=card.record.previewHtml;}
    el.replaceChildren(article);el.classList.remove('viewer-rule-loading');
  }catch{if(el.isConnected&&version===renderVersion){el.innerHTML=`<p>Could not load the full rules. ${previewLink(card.record,'Open summary')}</p><button type="button" data-retry-rule>Retry</button>`;}}
  finally{el.removeAttribute('aria-busy');}
}
function renderDeck(){
  observer?.disconnect();renderVersion++;ruleQueue=[];
  const version=renderVersion,query=normalizeName(filterText),words=query.split(' ').filter(Boolean);
  const matches=resolved.cards.filter(c=>(!filterSource||c.sources.some(s=>s.kind===filterSource||s.kind+':'+s.id===filterSource))&&words.every(w=>normalizeName(c.record.name+' '+(c.record.body||'')+' '+(c.record.keywords||'')).includes(w)));
  const groups=groupOwnedAbilities(matches,resolved.classes,filterSource),cards=groups.flatMap(g=>g.cards);
  $('viewer-ability-count').textContent=`${cards.length} of ${resolved.cards.length} owned abilities & breakthroughs · Classes follow sheet order; abilities follow unlock level. Shared grants appear once, with all sources shown.`;
  const deck=$('viewer-ability-deck'),view=resolveCardView(cardView,smallScreen.matches);deck.dataset.view=view;
  let cardIndex=0;
  deck.innerHTML=groups.map(group=>`<section class="viewer-ability-group"><header class="viewer-ability-group-heading"><h3>${group.classRecord?previewLink(group.classRecord.record):esc(group.label)}</h3>${group.classRecord?`<span>Class level ${group.classRecord.level}</span>`:''}</header><div class="viewer-ability-group-cards">${group.cards.map(c=>{
    const i=cardIndex++;
    const sources=`<div class="viewer-sources"><span>From</span>${c.sources.map(s=>`<a href="${esc(s.url)}">${esc(s.name)}${s.level?' · L'+s.level:''}</a>`).join('')}</div>`;
    let content;
    if(view==='compact'){
      const preview=document.createElement('template');preview.innerHTML=c.record.previewHtml||'';
      content=compactAbilityCard(c,preview.content.querySelector('.ability-costs')?.outerHTML||'')+sources+compactAbilityKeywords(c.record);
    }else content=sources+`<div class="viewer-rule-loading" aria-busy="true"><h3>${previewLink(c.record)}</h3><p>Loading full rules…</p></div>`;
    return `<section class="viewer-owned-ability${c.kind==='breakthrough'?' is-breakthrough':''}" data-rule-index="${i}">${content}</section>`;
  }).join('')}</div></section>`).join('')||'<p>No matching owned abilities. Review the import or clear the filters.</p>';
  if(view==='compact')return;
  if('IntersectionObserver'in window)observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);queueRule(entry.target.querySelector('.viewer-rule-loading'),cards[Number(entry.target.dataset.ruleIndex)],version);}},{rootMargin:'500px'});
  deck.querySelectorAll('[data-rule-index]').forEach(el=>{if(observer)observer.observe(el);else queueRule(el.querySelector('.viewer-rule-loading'),cards[Number(el.dataset.ruleIndex)],version);});
  deck.querySelectorAll('[data-rule-index]').forEach(el=>el.addEventListener('click',event=>{if(event.target.closest('[data-retry-rule]'))queueRule(el.lastElementChild,cards[Number(el.dataset.ruleIndex)],version);}));
}
function setBusy(value){busy=value;$('viewer-import').querySelector('button').disabled=value;$('viewer-csv').disabled=value;$('viewer-clear').disabled=value||!characters.length;$('viewer-share').disabled=value||!characters.some(c=>c.sourceURL);root.querySelectorAll('[data-refresh-character]').forEach(el=>el.disabled=value);if(!value&&pendingSharedLink){pendingSharedLink=false;queueMicrotask(()=>void loadSharedLink());}}
async function importSheets(links){
  if(busy||!data)return;setBusy(true);showErrors([]);
  const errors=[];let count=0;
  for(const [i,url]of links.entries()){
    status(`Reading sheet ${i+1} of ${links.length}…`);
    try{saveCharacter(await fetchCharacterSheet(url));count++;render();}
    catch(error){errors.push(`Link ${i+1}: ${error.message==='Failed to fetch'?'The browser could not read the sheet. Check public viewing access, or import its Core CSV.':error.message}`);}
  }
  setBusy(false);render();showErrors(errors);status(`${count} sheet${count===1?'':'s'} loaded.${errors.length?' '+errors.length+' could not be read.':''}`);if(count)$('viewer-urls').value='';
}
async function loadSharedLink({preserveSelection=false,initial=false}={}){
  if(busy){pendingSharedLink=true;return;}
  const shared=parseViewerShareLink(location.href);if(!shared.hasSharedSheets)return;
  if (!shared.links.length) {
    sharedProgress(0,0,'');
    showErrors(shared.errors);
    status('This share link has no valid sheet references.');
    return;
  }

  const {cached,missing}=sharedSheetPlan(shared,characters);
  const cachedSelection=sharedCharacterSelection(shared,cached,selected,{preserveSelection});
  const libraryChanged=characters.length!==cached.length || characters.some((character,index)=>character!==cached[index]);
  const selectionChanged=cachedSelection!==selected;
  characters=cached;
  selected=cachedSelection;
  if (selectionChanged) {
    filterText='';
    filterSource='';
  }
  if (libraryChanged || selectionChanged) {
    persist();
  }
  if (initial || selectionChanged) render();
  else if (libraryChanged) library();
  const missingCount=missing.length;
  if(!missingCount){
    sharedProgress(0,0,'');
    showErrors(shared.errors);status('Shared characters restored from saved copies. Use Refresh to read updated sheet values.');return;
  }
  const revisionBefore=selectionRevision;
  setBusy(true);showErrors([]);
  sharedProgress(0,missingCount,'Connecting to character sheets…');
  const result=await readMissingSharedSheets(shared,characters,{
    onProgress:(index,total)=>{const message=`Reading character ${index} of ${total}…`;sharedProgress(index-1,total,message);status(message);},
    onSettled:(completed,total)=>sharedProgress(completed,total,completed===total?'Preparing character abilities…':`Read ${completed} of ${total} character sheets…`),
  });
  const selectedBefore=selected;
  for(const facts of result.loaded)saveCharacter(facts,{select:false});
  if(selectionRevision===revisionBefore){selected=sharedCharacterSelection(shared,characters,selected,{preserveSelection});persist();}
  setBusy(false);
  // Cached panels have not changed. Updating just the character list preserves
  // the visible ability cards, filters, keyboard focus and scroll position.
  if(selected!==selectedBefore){
    filterText='';
    filterSource='';
    render();
  }else if(result.loaded.length)library();
  sharedProgress(0,0,'');
  showErrors(result.errors);status(`${result.cached.length} saved character${result.cached.length===1?'':'s'} reused; ${result.loaded.length} new sheet${result.loaded.length===1?'':'s'} loaded.${result.errors.length?' '+result.errors.length+' could not be read.':''} Use Refresh to read updated sheet values.`);
}
$('viewer-import').addEventListener('submit',async event=>{
  event.preventDefault();await importSheets([...new Set($('viewer-urls').value.split(/\s+/).filter(Boolean))]);
});
$('viewer-csv').addEventListener('change',async event=>{
  if(!data||busy)return;setBusy(true);const errors=[];let count=0;
  for(const file of event.target.files){try{
    if(file.size>2_000_000)throw Error('CSV exceeds 2 MB. Export only Core.');
    const facts=parseCore(parseCSV(await file.text()),{title:file.name.replace(/\.csv$/i,'')});
    facts.issues.push('Imported from a local Core CSV. Add any breakthroughs in Review import; the CSV does not contain the separate Breakthrough tab.');saveCharacter(facts);count++;
  }catch(error){errors.push(`${file.name}: ${error.message}`);}}
  event.target.value='';setBusy(false);render();showErrors(errors);status(`${count} local Core CSV${count===1?'':'s'} imported. No sheet was edited.`);
});
root.addEventListener('click',async event=>{
  const target=event.target.closest('button,a');if(!target||!data)return;
  if(target.hasAttribute('data-clear-characters')){
    if(busy||!characters.length||!confirm('Clear all characters and local corrections saved in this browser?'))return;
    characters=[];
    selected='';
    filterText='';
    filterSource='';
    selectionRevision++;
    if(parseViewerShareLink(location.href).hasSharedSheets){
      const url=new URL(location.href);
      url.hash='';
      history.replaceState(history.state,'',url);
    }
    persist();
    showErrors([]);
    render();
    status('All saved characters cleared.');
    $('viewer-urls').focus();
    return;
  }
  if(target.hasAttribute('data-share-characters')){
    try{
      const share=createViewerShareLink(characters,{baseURL:location.href,selectedId:selected});
      $('viewer-share-link').value=share.url;$('viewer-share-output').hidden=false;
      $('viewer-share-note').textContent=`Opens ${share.count} linked character${share.count===1?'':'s'} automatically and replaces the current character list. Saved copies of matching sheets are reused. Includes source sheet links, not local corrections.${share.omitted?' '+share.omitted+' local CSV import'+(share.omitted===1?' is':'s are')+' excluded.':''} Sheets must remain readable without signing in.`;
      try{await navigator.clipboard.writeText(share.url);status('Share link copied. Opening it loads all linked characters automatically.');}
      catch{$('viewer-share-link').focus();$('viewer-share-link').select();status('Your browser could not copy automatically. Copy the selected share link.');}
    }catch(error){status(error.message);}
    return;
  }
  if(target.hasAttribute('data-select-character')){selectionRevision++;selected=target.dataset.selectCharacter;filterText='';filterSource='';persist();render();return;}
  if(target.hasAttribute('data-open-review')){$('viewer-review').open=true;return;}
  if(target.hasAttribute('data-add-class')){$('viewer-edit-classes').insertAdjacentHTML('beforeend',classEdit());return;}
  if(target.hasAttribute('data-add-breakthrough')){$('viewer-edit-breakthroughs').insertAdjacentHTML('beforeend',btEdit());return;}
  if(target.hasAttribute('data-remove-row')){target.closest('.viewer-edit-row').remove();return;}
  if(target.hasAttribute('data-remove-character')){
    const f=current();if(!confirm(`Remove ${f.name} from this browser? The original sheet will remain unchanged.`))return;
    characters=characters.filter(c=>c.id!==selected);selected=characters[0]?.id||'';persist();render();return;
  }
  if(target.hasAttribute('data-refresh-character')){
    const f=current();if(busy||!f?.sourceURL)return;
    if(f.localEdits&&!confirm('Refresh from the sheet and replace your local corrections?'))return;
    setBusy(true);status(`Refreshing ${f.name}…`);
    try{const fresh=await fetchCharacterSheet(f.sourceURL);const index=characters.findIndex(c=>c.id===f.id);if(index>=0){characters[index]={...fresh,id:f.id};persist();render();}status('Sheet refreshed using the current manual.');}
    catch(error){showErrors([error.message]);status('Refresh failed. The saved copy is still available.');}finally{setBusy(false);}
  }
});
root.addEventListener('submit',event=>{
  if(event.target.id!=='viewer-review-form')return;event.preventDefault();const form=event.target,f=current(),values=new FormData(form);
  f.name=String(values.get('name')).trim()||f.name;f.race=String(values.get('race'));f.subrace=f.race==='Demon'?(CLAN_NAMES[values.get('clan')]||''):String(values.get('subrace'));
  f.extraClans=values.get('extra-clan')?[CLAN_NAMES[values.get('extra-clan')]]:[];
  f.classes=[...form.querySelectorAll('[data-class-row]')].map(row=>({name:row.querySelector('[name="class-name"]').value,level:Number(row.querySelector('[name="class-level"]').value)})).filter(c=>c.name);
  f.breakthroughs=[...form.querySelectorAll('[name="breakthrough-name"]')].map(el=>el.value).filter(Boolean);
  f.issues=f.issues.filter(i=>!/^Core row \d+:|^No Class \/ Class Level|^Primary race was not found|^Character name was not found|^The optional Breakthrough tab|^Imported from a local Core CSV/.test(i));
  f.localEdits=true;persist();render();status('Local corrections applied. The original sheet was not edited.');
});
root.addEventListener('input',event=>{if(event.target.id==='viewer-ability-search'){filterText=event.target.value;renderDeck();}});
root.addEventListener('change',event=>{
  if(event.target.id==='viewer-ability-source'){filterSource=event.target.value;renderDeck();}
  if(event.target.id==='viewer-card-view'){cardView=event.target.value;persist();renderDeck();}
});
smallScreen.addEventListener('change',()=>{if(data&&current()&&cardView==='auto')renderDeck();});
addEventListener('hashchange',()=>{if(data)void loadSharedLink();});
async function init(){
  try{
    restore();
    const shared=parseViewerShareLink(location.href);
    const missingCount=shared.hasSharedSheets?sharedSheetPlan(shared,characters).missing.length:0;
    if(missingCount)sharedProgress(0,missingCount,'Preparing manual data…');
    const response=await fetch('/assets/builder-data.json',{cache:'no-cache'});if(!response.ok)throw Error('Rules unavailable');data=await response.json();
    const hasValidShare=parseViewerShareLink(location.href).links.length>0;
    if(!hasValidShare){
      render();
      status(characters.length?'Saved characters restored. Refresh a sheet to read its latest values.':'Paste sheet links to get started. No source sheets will be edited.');
    }
    await loadSharedLink({preserveSelection:true,initial:hasValidShare});
  }catch{sharedProgress(0,0,'');status('The manual data could not be loaded. Reload the page to try again.');$('viewer-import').querySelector('button').disabled=true;}
}
void init();
