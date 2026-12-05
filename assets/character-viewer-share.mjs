import {parseSheetURL} from './character-sheet-model.mjs';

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
