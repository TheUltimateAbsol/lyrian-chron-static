// Optional read-only tools for browsers that expose WebMCP. Data loads on demand.
(() => {
  const context=document.modelContext || navigator.modelContext;
  if (!context?.registerTool) return;
  const cache=new Map();
  async function records(name) {
    if (!cache.has(name)) cache.set(name, fetch('/data/'+name+'.json').then(async response=>{
      if (!response.ok) throw Error('Rules data unavailable');
      return response.json();
    }).catch(error=>{cache.delete(name);throw error;}));
    return cache.get(name);
  }
  const string={type:'string'};
  function tool(name,description,properties,execute,required=[]) {
    Promise.resolve(context.registerTool({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
      annotations:{readOnlyHint:true},execute:async args=>JSON.stringify(await execute(args))})).catch(()=>{});
  }
  tool('query_rules','Search all record types with typed filters. Examples: kind:Ability attack:Heavy ap<=2, tier>1 heart:Fitness, soul:Focus skill3:Medicine, xp>=100 xp<=200, damage:Fire, keyword:"Encounter Start". Result URLs cite full rules; damage and attack are mentions. Use get_query_fields for available fields.',{query:string,offset:{type:'integer',minimum:0}},async ({query,offset=0})=>{
    const [{parseQuery,matches,fold},data]=await Promise.all([import('/assets/rules-query.mjs'),records('query-index')]);
    const parsed=parseQuery(query);
    if(parsed.error)return {error:parsed.error};
    const grantFilters=parsed.filters.filter(f=>f[0].startsWith('grant.')).map(([k,...rest])=>[k.slice(6),...rest]);
    const hits=data.records.filter(r=>matches(r.facets,parsed) && (!parsed.text || fold(r.name).includes(parsed.text) || (r.rules && parsed.text.split(' ').every(t=>fold(r.rules).includes(t)))));
    return {version:data.version,total:hits.length,results:hits.slice(offset,offset+25).map(r=>({name:r.name,url:r.url,kind:r.facets.kind[0],rules:r.rules,grants:grantFilters.length?r.facets.grants?.filter(g=>matches(g,{filters:grantFilters})):undefined,matched:Object.fromEntries(parsed.filters.map(([k])=>[k,r.facets[k]])),evidence:Object.entries(r.evidence).filter(([key])=>parsed.filters.some(([k,,v])=>fold(key)===fold(k+' '+v))).map(([,v])=>v)}))};
  },['query']);
  tool('get_query_fields','List supported fields, types and examples, or provide a field name to discover its observed values including exact keyword, skill, source and damage names.',{field:string},async({field}={})=>{
    const schema=(await records('manifest')).query;
    if(!field)return schema;
    const key=field.toLowerCase();if(!Object.hasOwn(schema.fields,key))return {error:'Unknown field',fields:Object.keys(schema.fields)};
    return {field:key,type:schema.fields[key],values:(await records('query-values')).values[key]};
  });
  tool('check_equipment_plan','Check an item and selected option URLs from the equipment-options collection. Returns slot conflicts, missing alloy and prerequisite mods, unresolved conditions, and source links. A pass still requires review of the cited rules.',{item_url:string,option_urls:{type:'array',items:string},attachment_urls:{type:'array',items:string}},async({item_url,option_urls,attachment_urls})=>{
    const [{checkEquipmentPlan},items,opts,manifest]=await Promise.all([import('/assets/equipment-check.mjs'),records('items'),records('equipment-options'),records('manifest')]);
    const item=items.records.find(r=>r.url===item_url);if(!item)return {error:'Supply a canonical item URL.'};
    return checkEquipmentPlan(item,opts.records,option_urls,manifest.query.crafting.limits,attachment_urls);
  },['item_url','option_urls']);
  tool('find_abilities','Find player or monster abilities by name, rules text, keyword, resource costs and granting class tier. Results include citation URLs.',
    {text:string,keyword:string,ap:{type:'integer'},rp:{type:'integer'},mp:{type:'integer'},tier:{type:'integer'},monsters:{type:'boolean'},offset:{type:'integer',minimum:0}},async args=>{
      const names=args.monsters?['monster-actions','monster-abilities']:['abilities'];
      const [grants,classes,...sets]=await Promise.all(['grants','classes',...names].map(records));
      const classUrls=new Set(classes.records.filter(c=>Number(c.tier)===args.tier).map(c=>c.url));
      const tierTargets=new Set(grants.records.filter(e=>classUrls.has(e.source)).map(e=>e.target));
      const matches=sets.flatMap(s=>s.records).filter(r=>{
        if(args.tier && !tierTargets.has(r.url)) return false;
        if(args.keyword && !r.keywords.some(k=>k.toLowerCase()===args.keyword.toLowerCase())) return false;
        if(args.text && ![r.name,r.description,r.descriptions,r.benefit1,r.benefit2,r.benefit3,r.benefit4].join(' ').toLowerCase().includes(args.text.toLowerCase())) return false;
        return ['AP','RP','MP'].every(k=>{
          const n=args[k.toLowerCase()],cost=r.costs[k];
          return n===undefined || cost.value===n || cost.values?.includes(n);
        });
      });
      const start=args.offset||0;
      return {version:grants.version,total:matches.length,results:matches.slice(start,start+30).map(({name,url,costs,otherCosts})=>({name,url,costs,otherCosts}))};
    });
  tool('find_unlock_paths','Look up incoming and outgoing ability grants for a canonical manual record URL. Includes levels, conditions and intermediate grants.',
    {url:string},async ({url})=>{
      const data=await records('grants');
      return {version:data.version,grants:data.records.filter(e=>e.source===url || e.target===url)};
    },['url']);
})();
