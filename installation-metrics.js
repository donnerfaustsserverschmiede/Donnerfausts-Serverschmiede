// Access only the Axt & Klaue D1 binding, never Mafivera or website-account data.
export async function installationSummary(env,now=Date.now()){
 try{
  const db=env.AXT_DB;
  await db.prepare("CREATE TABLE IF NOT EXISTS axt_installations (installation_hash TEXT PRIMARY KEY NOT NULL, first_seen_at INTEGER NOT NULL)").run();
  const r=await db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN first_seen_at>=? AND first_seen_at<=? THEN 1 ELSE 0 END),0) AS last24h FROM axt_installations").bind(now-86400000,now).first();
  if(!Number.isSafeInteger(r?.total)||!Number.isSafeInteger(r?.last24h))throw Error("Invalid installation totals");
  return {total:r.total,last24h:r.last24h};
 }catch{return {total:null,last24h:null}}
}
