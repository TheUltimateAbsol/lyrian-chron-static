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
