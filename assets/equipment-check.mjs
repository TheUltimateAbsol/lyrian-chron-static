// This checks necessary conditions. Passing never certifies a complete build.
export function checkEquipmentPlan(item,options,chosen,limits,attachmentUrls=[]){
 const blockers=[],review=[],use={},seen=new Set(),byUrl=new Map(options.map(o=>[o.url,o]));
 if(attachmentUrls.length>1)blockers.push('A weapon may carry at most one artifice attachment.');
 for(const url of attachmentUrls){
  const fit=item.attachments?.find(a=>a.url===url);
  if(!fit)blockers.push('No supported attachment slot or matching host for '+url);
  else review.push(fit.condition,'Check the attachment’s own slots separately from its host weapon.');
 }
 const selected=[];
 for(const url of chosen){
  const o=byUrl.get(url);if(!o){blockers.push('Unknown option: '+url);continue;}
  if(seen.has(url)){blockers.push('Repeated option: '+o.name);continue;}seen.add(url);
  const target=o.targets.find(t=>t.url===item.url);
  if(!target){blockers.push(o.name+' has no listed compatibility with '+item.name);continue;}
  selected.push(o);if(target.condition)review.push(target.condition);
  for(const [slot,n] of Object.entries(o.slotUse))use[slot]=(use[slot]||0)+n;
 }
 if(item.name==='Armor (Light)'&&selected.some(o=>o.name==='Perfect Shell')&&use.Frame)blockers.push('Perfect Shell light armor cannot take a frame mod.');
 const cap={...limits,'Artifice parts':1};
 const part=selected.find(o=>o.slot==='Artifice parts');if(part)cap.C=part.cSlots;
 for(const [slot,used] of Object.entries(use)){
  if(cap[slot]!=null&&used>cap[slot])blockers.push(slot+' uses '+used+' slots, maximum '+cap[slot]);
  if(slot==='C' && !part)review.push('C capacity is unverified. Check the artifice material and whether the regular parts schedule applies.');
 }
 const selectedUrls=new Set(selected.map(o=>o.url));
 for(const o of selected){
  if(o.materialOptions?.length&&!o.materialOptions.some(m=>selectedUrls.has(m.url)))blockers.push(o.name+' requires a matching special material.');
  for(const req of o.prerequisiteOptions||[])if(!selectedUrls.has(req.url))blockers.push(o.name+' requires '+req.name+'.');
 }
 return {item:item.url,attachments:attachmentUrls,status:blockers.length?'blocked':'requires rules review',use,capacity:cap,blockers,
 review:[...new Set([...review,'Confirm crafter abilities, material access, crafting points, item text and any other conditions.'])],
 options:selected.map(o=>({name:o.name,url:o.url,listed:o.listed,effect:o.description,source:o.source.url})),
 guide:new URL('/reference/weapon-crafting/',item.url).href};
}
