import {parseSheetURL,fetchCharacterSheet} from './character-sheet-model.mjs';

function sheetId(character){
  if(character.spreadsheetId)return character.spreadsheetId;
  try{return parseSheetURL(character.sourceURL).spreadsheetId;}catch{return '';}
}

export function sharedSheetPlan(shared,characters){
  const cachedById=new Map(characters.map(c=>[sheetId(c),c]));
  const references=shared.links.map(url=>({url,id:parseSheetURL(url).spreadsheetId}));
  return {references,cached:references.filter(r=>cachedById.has(r.id)).map(r=>cachedById.get(r.id)),missing:references.filter(r=>!cachedById.has(r.id))};
}

export function sharedCharacterSelection(shared,characters,selected,{preserveSelection=false}={}){
  const references=sharedSheetPlan(shared,characters).references;
  const ids=new Set(references.map(r=>r.id)),current=characters.find(c=>c.id===selected);
  if(preserveSelection&&current&&ids.has(sheetId(current)))return selected;
  const preferred=characters.find(c=>sheetId(c)===shared.focus&&ids.has(sheetId(c)));
  if(preferred)return preferred.id;
  if(current&&ids.has(sheetId(current)))return selected;
  for(const ref of references){const match=characters.find(c=>sheetId(c)===ref.id);if(match)return match.id;}
  return selected;
}

// Read only missing references. Do not select tabs, render panels or overwrite
// saved copies as each network request finishes.
export async function readMissingSharedSheets(shared,characters,{fetchSheet=fetchCharacterSheet,onProgress=()=>{},onSettled=()=>{}}={}){
  const {cached,missing}=sharedSheetPlan(shared,characters),loaded=[],errors=[...shared.errors];
  for(const [index,ref]of missing.entries()){
    onProgress(index+1,missing.length);
    try{loaded.push(await fetchSheet(ref.url));}catch(error){errors.push(`Shared sheet: ${error.message==='Failed to fetch'?'The browser could not read the sheet. Check public viewing access, or import its Core CSV.':error.message}`);}
    onSettled(index+1,missing.length);
  }
  return {cached,loaded,errors};
}

// Only public source references belong in a share URL, never sheet contents or
// browser-local corrections. A fragment is not sent to the static web server.
export function createViewerShareLink(characters,{baseURL,selectedId}={}){
  const refs=new Map();let omitted=0,focus='';
  for(const character of characters){
    let ref;try{ref=parseSheetURL(character.sourceURL);}catch{omitted++;continue;}
    if(!refs.has(ref.spreadsheetId))refs.set(ref.spreadsheetId,ref);
    if(character.id===selectedId)focus=ref.spreadsheetId;
  }
  if(!refs.size)throw Error('There are no linked sheets to share. Local CSV imports cannot be loaded by someone else from a link.');
  const url=new URL('/character-viewer/',baseURL),params=new URLSearchParams();
  for(const ref of refs.values())params.append('sheet',ref.spreadsheetId+(ref.gid?':'+ref.gid:''));
  if(focus)params.set('focus',focus);
  url.hash=params.toString();
  return {url:url.href,count:refs.size,omitted};
}

export function parseViewerShareLink(input){
  const params=new URLSearchParams(new URL(input).hash.slice(1)),tokens=params.getAll('sheet'),refs=new Map(),errors=[];
  for(const [index,token]of tokens.entries()){
    if(!/^[A-Za-z0-9_-]+(?::\d+)?$/.test(token)){errors.push(`Shared sheet ${index+1} has an invalid reference.`);continue;}
    const [id,gid]=token.split(':'),ref=parseSheetURL(`https://docs.google.com/spreadsheets/d/${id}/edit${gid?'?gid='+gid:''}`);
    if(!refs.has(id))refs.set(id,ref);
  }
  const focus=params.get('focus');
  return {hasSharedSheets:tokens.length>0,links:[...refs.values()].map(ref=>ref.url),focus:refs.has(focus)?focus:'',errors};
}
