import {MAIN,SUB,lineagePool} from './builder-engine.mjs';

export const normalizeName=value=>String(value??'').normalize('NFKD').toLowerCase().replace(/&amp;/g,'&').replace(/[’'`]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
export const CLAN_NAMES={wi:'Wi',lir:'Lir',d:'D’',ar:'Ar',lu:'Lu',ni:'Ni',un:'Un',vi:'Vi',none:'Unaffiliated'};
export const COMBAT_STATS=['HP','Mana','AP','RP','Evasion','Guard','Dodge','Block','Potency','Initiative','Save bonus','Speed'];
const number=value=>{
  const raw=String(value??'').trim().replace(/,/g,'');
  return /^[+-]?\d+(?:\.\d+)?$/.test(raw)?Number(raw):null;
};
const nextValue=(row,col)=>row.slice(col+1,col+5).find(v=>String(v??'').trim()!=='')??'';
const baseName=name=>String(name||'').replace(/\s*(?:\([^)]*\)\s*)+$/,'').trim();

export function parseCSV(input){
  const text=String(input).replace(/^\uFEFF/,''),rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=false;else cell+=ch;}
    else if(ch==='"'&&!cell)quoted=true;
    else if(ch===','){row.push(cell);cell='';}
    else if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}
    else cell+=ch;
  }
  if(quoted)throw Error('The CSV contains an unfinished quoted cell. Export the Core tab again.');
  if(cell||row.length){row.push(cell);rows.push(row);}
  return rows;
}

export function parseSheetURL(input){
  let url;try{url=new URL(String(input).trim());}catch{throw Error('Enter a complete Google Sheets link.');}
  if(url.protocol!=='https:'||url.hostname!=='docs.google.com'||url.username||url.password||url.port)throw Error('Use an https://docs.google.com/spreadsheets/ link.');
  const match=url.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/);
  if(!match)throw Error('This link is not a Google spreadsheet.');
  const gid=url.searchParams.get('gid')||url.hash.match(/(?:^#|[&#])gid=(\d+)/)?.[1]||'';
  if(gid&&!/^\d+$/.test(gid))throw Error('The sheet tab ID must be numeric.');
  return {spreadsheetId:match[1],gid,url:`https://docs.google.com/spreadsheets/d/${match[1]}/edit${gid?'?gid='+gid+'#gid='+gid:''}`};
}

export function parseCore(rows,{sourceURL='',title=''}={}){
  const issues=[],stats={main:{},sub:{},combat:{}},classes=[];
  let name='',race='',subrace='',spiritCore=null,experience=null;
  const heading=rows.findIndex(row=>row.some(v=>normalizeName(v)==='main stats'));
  const top=rows.slice(0,heading>=0?heading:Math.min(rows.length,15));
  for(const row of top)for(let col=0;col<row.length;col++){
    const label=normalizeName(row[col]),value=String(nextValue(row,col)).trim();
    if(['name','character name'].includes(label)&&!name)name=value;
    if(['race','primary race'].includes(label)&&!race)race=value;
    if(/^(?:sub race|subrace|ancestry|clan|house)(?: |$)/.test(label)&&!subrace)subrace=value;
    if(label==='spirit core')spiritCore=number(value);
    if(['exp','experience','unspent exp'].includes(label))experience=number(value);
    const field=COMBAT_STATS.find(n=>normalizeName(n)===label);
    if(field&&!(field in stats.combat)){
      const n=number(value.replace(/\s*(?:ft|feet)\.?$/i,''));if(n!==null)stats.combat[field]=n;
    }
  }
  if(heading<0&&!name&&!race)throw Error('This does not look like a Core tab. Import the character’s Core tab, not its Abilities or planner tab.');
  if(heading>=0){
    for(const [label,fields,target]of [['main stats',MAIN,stats.main],['sub stats',SUB,stats.sub]]){
      const col=rows[heading].findIndex(v=>normalizeName(v)===label);if(col<0)continue;
      for(const row of rows.slice(heading+1,heading+14)){
        const field=fields.find(n=>normalizeName(n)===normalizeName(row[col]));
        if(field&&!(field in target)){const n=number(nextValue(row,col));if(n!==null)target[field]=n;}
      }
    }
  }
  const classHeader=rows.findIndex(row=>row.some(v=>['class','class name'].includes(normalizeName(v)))&&row.some(v=>['class level','level'].includes(normalizeName(v))));
  if(classHeader>=0){
    const head=rows[classHeader],nameCol=head.findIndex(v=>['class','class name'].includes(normalizeName(v))),levelCol=head.findIndex(v=>['class level','level'].includes(normalizeName(v)));
    for(let r=classHeader+1;r<Math.min(rows.length,200);r++){
      const row=rows[r],raw=String(row[nameCol]??'').trim();
      if(/^(?:weapon|character creation array|main stat array)$/i.test(raw))break;
      if(!raw)continue;
      const n=number(row[levelCol]);if(n===0)continue;
      const level=n!==null&&Number.isInteger(n)&&n>=1&&n<=8?n:null;
      classes.push({name:raw,level,row:r+1,reportedLevel:String(row[levelCol]??'')});
      if(level===null)issues.push(`Core row ${r+1}: “${raw}” has no valid class level (1–8); its abilities are excluded until corrected.`);
    }
  }else issues.push('No Class / Class Level table was found. Review the import before relying on the ability list.');
  if(!name)issues.push('Character name was not found.');
  if(!race)issues.push('Primary race was not found.');
  for(const field of [...MAIN,...SUB])if(!(field in stats.main)&&!(field in stats.sub))issues.push(`${field} was not found in the main/sub-stat blocks.`);
  return {name:name||title||'Unnamed character',race,subrace,classes,stats,spiritCore,experience,breakthroughs:[],extraClans:[],issues,sourceURL,readAt:new Date().toISOString(),localEdits:false};
}

export function parseBreakthroughs(rows){
  // Google’s query export drops the text header of a numeric XP column.
  // Validate the remaining owned-purchases headings instead of that cell alone.
  const header=rows.findIndex(row=>normalizeName(row[0])==='breakthrough'&&(row.some(v=>/^(?:xp spent|exp spent)$/.test(normalizeName(v)))||(normalizeName(row[2])==='requirement'&&normalizeName(row[3])==='description')));
  if(header<0)throw Error('The optional Breakthrough tab was not recognized; no breakthroughs were inferred from it.');
  const names=rows.slice(header+1,header+101).map(row=>String(row[0]??'').trim()).filter(Boolean);
  // Zero EXP means a creation purchase, not an unowned breakthrough.
  const mixed=names.some(n=>normalizeName(baseName(n))==='mixed house');
  const extraClans=mixed?rows.slice(header+1).flatMap(row=>String(row[5]||'').split(/[,;/\n+&]/)).map(s=>s.trim()).filter(Boolean):[];
  return {names,extraClans};
}

export function matchNamed(items,name,{base=false}={}){
  const key=normalizeName(name);
  if(!key)return null;
  const exact=items.filter(x=>normalizeName(x.name)===key||normalizeName(x.classId||x.ancestryId||x.primaryRaceId||x.breakthroughId)===key);
  if(exact.length===1)return exact[0];
  if(base){const matches=items.filter(x=>normalizeName(baseName(x.name))===normalizeName(baseName(name)));if(matches.length===1)return matches[0];}
  if(['iaido','iaido style'].includes(key))return items.find(x=>x.classId==='iai-style')||null;
  return null;
}

function clanKeys(raw){
  return String(raw||'').split(/[,;/\n+&]/).map(s=>normalizeName(s).replace(/\b(?:house|clan)\b/g,'').trim()).map(s=>['homeless','unaffiliated','no clan'].includes(s)?'none':s).filter(s=>s in CLAN_NAMES);
}

export function resolveCharacter(facts,data){
  const issues=[...(facts.issues||[])],cards=new Map(),classes=new Map(),breakthroughs=[];
  const race=matchNamed(data.races,facts.race),ancestry=matchNamed(data.ancestries,facts.subrace);
  if(!race)issues.push(`Unmatched primary race: “${facts.race||'not listed'}”.`);
  const addAbility=(id,source,seen=new Set())=>{
    if(!id||seen.has(id))return;seen.add(id);const record=data.abilities[id];
    if(!record){issues.push(`Rules record missing for an ability granted by ${source.name}.`);return;}
    if(!cards.has(id))cards.set(id,{id,record,kind:'ability',sources:[]});
    const list=cards.get(id).sources,key=JSON.stringify([source.kind,source.id,source.level]);
    if(!list.some(s=>s.key===key))list.push({...source,key});
    if(record.associatedAbility)addAbility(record.associatedAbility,source,seen);
  };
  const addClass=(record,level,{inferred=false,origin=''}={})=>{
    if(!record||!Number.isInteger(level)||level<1||level>8)return;
    const old=classes.get(record.classId);
    if(!old||old.level<level)classes.set(record.classId,{record,level,inferred,origin});
  };
  for(const row of facts.classes||[]){
    const c=matchNamed(data.classes,row.name);
    if(!c){issues.push(`Unmatched class: “${row.name}”${row.row?' (Core row '+row.row+')':''}. It was not guessed.`);continue;}
    if(!Number.isInteger(row.level)||row.level<1||row.level>8)continue;
    if(classes.has(c.classId))issues.push(`Duplicate ${c.name} rows: using the highest listed level, not adding levels together.`);
    addClass(c,row.level);
  }
  for(const name of facts.breakthroughs||[]){
    const b=matchNamed(data.breakthroughs,name,{base:true});
    if(!b){issues.push(`Unmatched breakthrough: “${name}”.`);continue;}
    if(breakthroughs.some(x=>x.indexId===b.indexId))continue;
    breakthroughs.push(b);
    const source={kind:'breakthrough',id:b.indexId,name:b.name,url:b.url};
    cards.set('breakthrough:'+b.indexId,{id:'breakthrough:'+b.indexId,record:b,kind:'breakthrough',sources:[source]});
    if(b.ability)addAbility(b.ability,source);
  }
  const racialClass=(body,origin)=>{
    const match=String(body||'').match(/start with the (.+?) class unlocked(?: and at level (\d+))?/i);
    if(!match)return;const c=matchNamed(data.classes,match[1]);
    if(c)addClass(c,Number(match[2]||1),{inferred:true,origin});else issues.push(`Unmatched class grant in ${origin}: ${match[1]}.`);
  };
  if(race){
    const config={race:race.primaryRaceId,weeks:[{events:breakthroughs.map(b=>({type:'breakthrough',id:b.indexId}))}]};
    const pool=lineagePool(config,data),hybrid=pool!==race.name;
    let primary=[race.ability1,race.ability2].filter(Boolean);
    if(hybrid&&race.primaryRaceId==='human')primary=primary.filter(id=>data.abilities[id]?.name!=='Human Adaptability');
    for(const id of primary)addAbility(id,{kind:'race',id:race.primaryRaceId,name:race.name,url:race.url});
    if(race.primaryRaceId==='demon'){
      const mixed=breakthroughs.some(b=>normalizeName(baseName(b.name))==='mixed house');
      const keys=[...new Set([...clanKeys(facts.subrace),...(facts.extraClans||[]).flatMap(clanKeys)])].slice(0,mixed?2:1);
      if(!keys.length)issues.push('Demon clan is not recognized. Choose the clan in Review import; other clans were not assumed.');
      if(mixed&&keys.length<2)issues.push('Mixed House is listed, but its second clan is not known.');
      for(const key of keys){const feature=race[key];if(!feature)continue;
        const source={kind:'race',id:'demon:'+key,name:CLAN_NAMES[key]+' clan',url:race.url};
        addAbility(feature.ability,source);racialClass(feature.text,source.name);
      }
    }else if(ancestry&&ancestry.primaryRace===pool){
      let ids=[ancestry.trait1,ancestry.trait2,ancestry.trait3].filter(Boolean);
      if(hybrid&&ancestry.ancestryId==='high-fae')ids=ids.map(id=>/Faerie? Flash II/.test(data.abilities[id]?.name||'')?data.races.find(r=>r.name==='Fae')?.ability1:id);
      for(const id of ids){addAbility(id,{kind:'race',id:ancestry.ancestryId,name:ancestry.name,url:ancestry.url});racialClass(data.abilities[id]?.body,ancestry.name);}
    }else if(!['human','demon'].includes(race.primaryRaceId)||hybrid){
      issues.push(ancestry?`${ancestry.name} is not a ${pool} sub-race. Its traits were excluded; review the race or hybrid breakthrough.`:`Unmatched or missing ${pool} sub-race: “${facts.subrace||'not listed'}”.`);
    }
  }
  const orderedClasses = [...classes.values()].sort((a, b) => b.level - a.level);
  for(const {record:c,level}of orderedClasses)for(const [unlock,slot]of [[1,'keyAbility'],[2,'ability1'],[4,'ability2'],[6,'ability3'],[8,'ultimateAbility']])if(level>=unlock)addAbility(c[slot],{kind:'class',id:c.classId,name:c.name,url:c.url,level:unlock,ownedLevel:level});
  return {race,ancestry:race?.primaryRaceId==='demon'?null:ancestry,classes:orderedClasses,breakthroughs,cards:[...cards.values()],issues:[...new Set(issues)]};
}

export async function fetchCharacterSheet(input,{fetcher=fetch,signal}={}){
  const ref=parseSheetURL(input);
  const read=async url=>{
    const response=await fetcher(url,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',signal:signal||AbortSignal.timeout(25000)});
    if(!response.ok)throw Error(`Google could not provide a read-only export (HTTP ${response.status}). The sheet must be viewable without signing in, or you can import its Core CSV locally.`);
    const csv=await response.text();
    if(csv.length>2_000_000)throw Error('This export is too large. Export only the Core tab as CSV.');
    if(/<!doctype html|<html\b/i.test(csv.slice(0,500)))throw Error('Google returned a sign-in page instead of CSV. Use a publicly viewable sheet or a local Core CSV export.');
    return parseCSV(csv);
  };
  const coreURL=new URL(`https://docs.google.com/spreadsheets/d/${ref.spreadsheetId}/export`);
  coreURL.search=new URLSearchParams({format:'csv',range:'A1:AZ200',...(ref.gid?{gid:ref.gid}:{})});
  let facts;
  try{facts=parseCore(await read(coreURL.href),{sourceURL:ref.url});}
  catch(error){
    if(!ref.gid||!/Core tab/.test(error.message))throw error;
    coreURL.searchParams.delete('gid');facts=parseCore(await read(coreURL.href),{sourceURL:ref.url});
  }
  const btURL=new URL(`https://docs.google.com/spreadsheets/d/${ref.spreadsheetId}/gviz/tq`);
  btURL.search=new URLSearchParams({tqx:'out:csv',sheet:'Breakthrough',range:'A1:I101',headers:'0'});
  try{const bt=parseBreakthroughs(await read(btURL.href));facts.breakthroughs=bt.names;facts.extraClans=bt.extraClans;}
  catch{facts.issues.push('The optional Breakthrough tab could not be read. Add any breakthroughs in Review import, especially hybrid or racial-flight unlocks.');}
  return {...facts,spreadsheetId:ref.spreadsheetId};
}
