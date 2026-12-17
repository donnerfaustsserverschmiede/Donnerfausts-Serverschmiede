// Aggregate only from Axt & Klaue's real foreground activity reports.
export async function activePlayerSummary(env,now=Date.now()){
 try{
  const db=env.AXT_DB;
  await db.prepare("CREATE TABLE IF NOT EXISTS axt_player_activity (account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, last_active_at INTEGER NOT NULL)").run();
  const row=await db.prepare("SELECT COUNT(*) AS n FROM axt_player_activity p JOIN accounts a ON a.id=p.account_id WHERE p.last_active_at>? AND p.last_active_at<=?").bind(now-86400000,now).first();
  return Number.isSafeInteger(row?.n)&&row.n>=0?row.n:null;
 }catch{return null;}
}
// The portal uses the same foreground timeout as the game moderation view.
export async function playersWithActivity(env,players,now=Date.now()){
 if(!players.length)return players;
 try{
  const ids=players.map(p=>p.id),{results}=await env.AXT_DB.prepare("SELECT DISTINCT s.account_id FROM axt_player_presence p JOIN account_sessions s ON s.token_hash=p.token_hash WHERE p.active=1 AND p.last_seen_at>? AND p.last_seen_at<=? AND s.expires_at>? AND s.account_id IN ("+ids.map(()=>"?").join(",")+")").bind(now-60000,now,now,...ids).all();
  const active=new Set(results.map(r=>r.account_id));return players.map(p=>({...p,active:!p.banUntil&&active.has(p.id)}));
 }catch{return players.map(p=>({...p,active:null}));}
}
