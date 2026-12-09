// The build, browser search, and optional agent tool share this field contract.
const numeric='ap rp mp tier level rangeft difficulty xp clim burden hp points cslots units polarityunits'.split(' ');
const categorical='kind keyword source attack damage deals heart soul skill skill1 skill3 role primaryrole secondaryrole lineage itemtype subtype monstertype danger range aptype rptype mptype slot mod weapon proficiency discipline material modsource conversion polarity requiresmod attachment countsas'.split(' ');
export const fields=Object.fromEntries([...numeric.map(k=>[k,'number']),...categorical.map(k=>[k,'text'])]);
for(const k of ['attack','damage','deals','keyword','ap','rp','mp','level'])fields['grant.'+k]=fields[k];
const aliases={cp:'points',equipment:'weapon',modslot:'slot',craftpoints:'points',type:'kind',keywords:'keyword',skills:'skill',hearts:'heart',souls:'soul',damagetype:'damage',attacktype:'attack',classlevel:'level',rangetype:'range',exp:'xp'};
export const fold=value=>String(value??'').toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function parseQuery(input){
 const filters=[];let error='';
 const remaining=input.replace(/(?:^|\s)([a-z][\w.-]*)\s*(:\s*(?:>=|<=|!=|>|<|=)?|>=|<=|!=|=|<|>)\s*(?:"([^"]*)"|([^\s"]+))/gi,(_,raw,op,quoted,bare)=>{
  const k=raw.toLowerCase(),key=aliases[k]||k,operator=op.replace(/[:\s]/g,'')||'=',value=quoted??bare;
  if(!Object.hasOwn(fields,key) && /^:\s+$/.test(op))return _;
  if(!Object.hasOwn(fields,key)) error='Unknown search field '+raw;
  else if(fields[key]==='number' && !/^[+-]?\d+(?:\.\d+)?$/.test(value)) {
    // Backwards compatibility for ap:variable (and similar cost-state filters).
    if(['ap','rp','mp'].includes(key)&&['fixed','variable','choice','unlisted'].includes(value.toLowerCase()) && ['=','!='].includes(operator)) filters.push([key+'type',operator,fold(value)]);
    else error=key+' requires a number';
  } else if(fields[key]==='text' && !['=','!='].includes(operator)) error=key+' supports equality or inequality only';
  else filters.push([key,operator,fields[key]==='number'?Number(value):key==='proficiency' && /^(?:wands?|channeling weapons?)$/i.test(value)?'channeling weapon':fold(value)]);
  return ' ';
 });
 return {text:fold(remaining),filters,error};
}
const compare=(a,op,b)=>op==='='?a===b:op==='>'?a>b:op==='<'?a<b:op==='>='?a>=b:op==='<='?a<=b:a!==b;
function groupMatches(facets,filters){
 const keys=new Set(filters.map(f=>f[0]));
 for(const key of keys){
  const tests=filters.filter(f=>f[0]===key), vals=(facets[key]||[]).map(v=>fields[key]==='number'?v:fold(v));
  if(!vals.length || tests.some(([,op,b])=>op==='!=' && vals.includes(b))) return false;
  if(fields[key]==='text'){
    if(!tests.every(([,op,b])=>op==='!=' || vals.includes(b)))return false;
  }else if(!vals.some(a=>tests.every(([,op,b])=>compare(a,op,b)))) return false;
 }
 return true;
}
export function matches(facets,query){
 if(query.error || !groupMatches(facets,query.filters.filter(f=>!f[0].startsWith('grant.')))) return false;
 const grant=query.filters.filter(f=>f[0].startsWith('grant.')).map(([k,...rest])=>[k.slice(6),...rest]);
 if(grant.length && !facets.grants?.some(g=>groupMatches(g,grant)))return false;
 const joined=query.filters.filter(f=>['tier','source','level'].includes(f[0]));
 return !facets.paths || joined.length<2 || facets.paths.some(path=>groupMatches(path,joined));
}
export const examples=[
 ['Which moves mention Heavy attacks for at most 2 AP?','kind:Ability attack:Heavy ap<=2'],
 ['Which Light attacks cost no MP as explicitly listed?','kind:Ability attack:Light mp=0'],
 ['Which Precise attacks have a fixed range of at least 30 feet?','attack:Precise rangeft>=30'],
 ['Which abilities mention Fire damage for less than 3 MP?','kind:Ability damage:Fire mp<3'],
 ['Which moves explicitly say they deal Fire damage with at most 2 AP?','kind:Ability deals:Fire ap<=2'],
 ['Which tier 1 classes can choose Fitness for Heart?','kind:Class tier=1 heart:Fitness'],
 ['Which classes above tier 1 can choose Focus for Soul and Medicine at level 3?','tier>1 soul:Focus skill3:Medicine'],
 ['Which Encounter Start abilities come from classes below tier 3?','keyword:"Encounter Start" tier<3'],
 ['Which breakthroughs cost 100 to 200 EXP inclusive?','type:Breakthrough xp>=100 xp<=200'],
 ['Which abilities have a variable AP cost?','kind:Ability aptype:variable'],
 ['Which classes offer Stealth at level 1?','kind:Class skill1:Stealth'],
 ['Which monsters have more than 50 HP?','kind:Monster hp>50'],
 ['Which tier 1 classes grant an Encounter Start ability?','kind:Class tier=1 grant.keyword:"Encounter Start"'],
 ['Which sub-races grant a feature mentioning Light attacks?','kind:"Sub-race" grant.attack:Light'],
 ['Which B mods are available to a one-handed katana for at most 30 crafting points?','kind:"Equipment mod" weapon:"Katana (One-Handed)" slot:B points<=30'],
 ['Which Artifice parts provide at least three C slots?','kind:"Crafting material" cslots>=3'],
 ['Which weapons or tools list the Burning Weapon alloy mod?','kind:Item mod:"Burning Weapon"'],
 ['Which standard weapon items cost at most 1,000 Clim?','subtype:Weapon clim<=1000']
];
