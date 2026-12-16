// Read-only projection of registered Axt & Klaue accounts. Called only after the
// existing website Master authorization; never expose credentials or profile JSON.
export async function axtPlayerSummary(env){
  if(!env.AXT_DB)return null;
  const counts=await env.AXT_DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN created_at >= datetime('now','-24 hours') THEN 1 ELSE 0 END),0) AS new24h FROM accounts").first();
  if(!counts)throw Error("Kontendaten nicht verfügbar");
  return {total:Number(counts.total),new24h:Number(counts.new24h)};
}
export async function axtPlayers(env, {q="",page=1}={}) {
  if(!env.AXT_DB) return null;
  const db=env.AXT_DB, size=30;
  const [counts,match,rows]=await Promise.all([
    axtPlayerSummary(env),
    db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE instr(lower(login_name),lower(?))>0 OR ?=''").bind(q,q).first(),
    db.prepare("SELECT login_name AS name, created_at FROM accounts WHERE instr(lower(login_name),lower(?))>0 OR ?='' ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?").bind(q,q,size,(page-1)*size).all()
  ]);
  if(!counts||!match)throw Error("Kontendaten nicht verfügbar");
  return {total:Number(counts.total),new24h:Number(counts.new24h),matches:Number(match.n),page,pageSize:size,players:(rows.results||[]).map(r=>({name:r.name,createdAt:r.created_at}))};
}
export function playerQuery(url){
  const q=(url.searchParams.get("q")||"").trim().slice(0,24);
  const page=Number(url.searchParams.get("page")||1);
  return {q,page:Number.isSafeInteger(page)&&page>=1&&page<=100000?page:1};
}
