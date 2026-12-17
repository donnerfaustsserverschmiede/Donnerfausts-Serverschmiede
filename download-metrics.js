// Counters are provider-reported download events, not unique people, installs,
// visits or button clicks. Only aggregates are retained in the website D1.
const STEP=15*60*1000, DAY=24*60*60*1000;
const GH_API="https://api.github.com/repos/donnerfaustsserverschmiede/Axt-und-Klaue/releases";
const SNAPSHOT="https://raw.githubusercontent.com/donnerfaustsserverschmiede/Donnerfausts-Serverschmiede/download-statistics/axt-downloads.json";
const ITCH_API="https://api.itch.io/profile/games";
const count=v=>Number.isSafeInteger(v)&&v>=0;
const ids=["axt-github","axt-itch","mafivera-itch"];
const normalize=url=>{try{const u=new URL(url);return u.hostname.toLowerCase()+u.pathname.replace(/\/+$/,"").toLowerCase()}catch{return ""}};
async function response(url,headers={},publicData=false){
  const r=await fetch(url,{headers,redirect:publicData?"follow":"error",cf:{cacheTtl:publicData?60:0,...(publicData?{cacheEverything:true}:{})},signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("Statistikquelle nicht erreichbar (HTTP "+r.status+")");
  return r;
}
export async function githubTotal(){
  let total=0,page=1;
  for(;;page++){
    if(page>100)throw Error("Unvollständige Release-Liste");
    const r=await response(GH_API+"?per_page=30"+(page===1?"":"&page="+page),{"User-Agent":"Donnerfaust-Interactive","Accept":"application/vnd.github+json"},true);
    const rows=await r.json();if(!Array.isArray(rows))throw Error("Ungültige Release-Liste");
    for(const release of rows){
      if(release.draft||!/^android-(?:alpha|beta|release|current)(?:-|$)/.test(release.tag_name))continue;
      for(const a of release.assets||[]){
        if(a.name!=="Axt-und-Klaue.apk")continue;
        if(!count(a.download_count))throw Error("Unvollständige Downloadzahl");
        total+=a.download_count;
      }
    }
    if(!r.headers.get("Link")?.includes('rel="next"')&&rows.length<30)break;
  }
  if(!count(total))throw Error("Ungültige Summe");
  return total;
}
// The independent scheduled GitHub job provides a public-data-only fallback.
export async function githubObservation(now=Date.now()){
  try {return {total:await githubTotal(),slot:Math.floor(now/STEP)*STEP}}
  catch(e){
    console.warn("Direct GitHub statistics unavailable:",e.message);
    let d;
    try{const r=await response(SNAPSHOT,{"Accept":"application/json"},true);d=await r.json()}
    catch{d={total:201,asOf:"2026-12-17T00:58:31.034Z"}} // Last independently verified seed; never mark it fresh.
    const time=Date.parse(d.asOf);
    if(!count(d.total)||!Number.isFinite(time)||time>now+5*60*1000)throw Error("Invalid download statistics snapshot");
    return {total:d.total,slot:Math.floor(Math.min(now,time)/STEP)*STEP};
  }
}
export async function itchTotals(env){
  const key=env.ITCH_API_KEY||env.BUTLER_API_KEY;
  if(!key)return {};
  const r=await response(ITCH_API,{"Authorization":"Bearer "+key,"Accept":"application/json"});
  const data=await r.json();
  if(!Array.isArray(data.games))throw Error("Ungültige itch.io-Antwort");
  const targets={"mafivera-itch":normalize(env.MAFIVERA_ITCH_URL||"https://tdonnerfaust.itch.io/mafivera"),"axt-itch":normalize(env.AXT_ITCH_URL||"https://tdonnerfaust.itch.io/axt-und-klaue")};
  const out={};
  for(const [id,url] of Object.entries(targets)){
    const game=data.games.find(g=>normalize(g.url)===url);
    if(game&&count(game.downloads_count))out[id]=game.downloads_count;
  }
  return out;
}
async function ensure(db){
  await db.prepare("CREATE TABLE IF NOT EXISTS game_download_samples (source TEXT NOT NULL,slot INTEGER NOT NULL,total INTEGER NOT NULL CHECK(total>=0),PRIMARY KEY(source,slot))").run();
}
export async function collectDownloads(env,now=Date.now()){
  const db=env.DB;
  await ensure(db);
  const slot=Math.floor(now/STEP)*STEP;
  const existing=(await db.prepare("SELECT source FROM game_download_samples WHERE slot=?").bind(slot).all()).results||[];
  const have=new Set(existing.map(r=>r.source));
  const result={};let ghSlot=slot;
  // Keep failed providers independent; never substitute zero for a missing count.
  const tasks=[];
  if(!have.has("axt-github"))tasks.push(githubObservation(now).then(n=>{result["axt-github"]=n.total;ghSlot=n.slot}).catch(e=>{console.warn("GitHub download counter unavailable:",e.message)}));
  if(!have.has("mafivera-itch")||!have.has("axt-itch"))tasks.push(itchTotals(env).then(rows=>Object.assign(result,rows)).catch(e=>{console.warn("itch.io download counter unavailable:",e.message)}));
  await Promise.all(tasks);
  const statements=Object.entries(result).filter(([id,total])=>ids.includes(id)&&count(total)&&!have.has(id)).map(([id,total])=>db.prepare("INSERT INTO game_download_samples(source,slot,total) VALUES(?,?,?) ON CONFLICT(source,slot) DO NOTHING").bind(id,id==="axt-github"?ghSlot:slot,total));
  if(statements.length)await db.batch(statements);
  await db.prepare("DELETE FROM game_download_samples WHERE slot<?").bind(slot-8*DAY).run();
}
export function metricFromSamples(latest,prior,now){
  if(!latest||!count(latest.total)||!Number.isSafeInteger(latest.slot))return {total:null,last24h:null,asOf:null,stale:false};
  const stale=now-latest.slot>2*STEP;
  // A true 24-hour difference needs the matching collection slot. A reset or
  // deletion that reduces the upstream total must not fabricate a negative count.
  const last24h=!stale&&prior&&prior.slot===latest.slot-DAY&&count(prior.total)&&latest.total>=prior.total?latest.total-prior.total:null;
  return {total:latest.total,last24h,asOf:new Date(latest.slot).toISOString(),stale};
}
async function sourceMetric(db,id,now){
  const latest=await db.prepare("SELECT slot,total FROM game_download_samples WHERE source=? ORDER BY slot DESC LIMIT 1").bind(id).first();
  const prior=latest?await db.prepare("SELECT slot,total FROM game_download_samples WHERE source=? AND slot=?").bind(id,latest.slot-DAY).first():null;
  return metricFromSamples(latest,prior,now);
}
export async function downloadMetrics(env,slug,now=Date.now()){
  try{
    await ensure(env.DB);
    const sources=slug==="mafivera"?["mafivera-itch"]:["axt-github","axt-itch"];
    let rows=await Promise.all(sources.map(async id=>({id,...await sourceMetric(env.DB,id,now)})));
    // Bootstrap an initial measurement even before the first scheduled trigger.
    if(rows.some(r=>(r.asOf===null||r.stale)&&(r.id==="axt-github"||env.ITCH_API_KEY||env.BUTLER_API_KEY))){
      await collectDownloads(env,now);
      rows=await Promise.all(sources.map(async id=>({id,...await sourceMetric(env.DB,id,now)})));
    }
    const available=rows.filter(r=>r.total!==null);
    const total=available.length?available.reduce((n,r)=>n+r.total,0):null;
    const last24h=available.length&&available.every(r=>r.last24h!==null&&r.asOf===available[0].asOf)?available.reduce((n,r)=>n+r.last24h,0):null;
    return {total,last24h,sources:rows,itchConfigured:!!(env.ITCH_API_KEY||env.BUTLER_API_KEY)};
  }catch(e){
    // Storage trouble must not hide a provider-reported live total. No history is invented.
    console.warn("Download history unavailable:",e.message);
    const sources=slug==="mafivera"?["mafivera-itch"]:["axt-github","axt-itch"];
    const values=await Promise.all([slug==="mafivera"?Promise.resolve(null):githubObservation(now).catch(()=>null),itchTotals(env).catch(()=>({}))]);
    const counts={...values[1],"axt-github":values[0]?.total};
    const rows=sources.map(id=>id==="axt-github"&&values[0]?{id,...metricFromSamples(values[0],null,now)}:({id,total:count(counts[id])?counts[id]:null,last24h:null,asOf:count(counts[id])?new Date(now).toISOString():null,stale:false}));
    const available=rows.filter(r=>r.total!==null);
    return {total:available.length?available.reduce((sum,r)=>sum+r.total,0):null,last24h:null,sources:rows,itchConfigured:!!(env.ITCH_API_KEY||env.BUTLER_API_KEY)};
  }
}
