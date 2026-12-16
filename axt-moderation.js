// Shared game/portal module. Append-only decisions are the authoritative state
// and the audit log at once, so a successful action can never be unlogged.
// All actor identities are supplied by the authenticated server, never the client.
const schema=[
 "CREATE TABLE IF NOT EXISTS axt_moderation_events (id INTEGER PRIMARY KEY AUTOINCREMENT, target_id TEXT NOT NULL, target_name TEXT NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('role','timeout','ban')), action TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', until_ms INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL, at_ms INTEGER NOT NULL)",
 "CREATE INDEX IF NOT EXISTS axt_moderation_target_kind ON axt_moderation_events(target_id,kind,id DESC)",
 "CREATE INDEX IF NOT EXISTS axt_moderation_actor ON axt_moderation_events(actor_id)"
];
// Explicitly approved by the operator; verified against the existing game account.
// This is a public player UUID, never a credential. Names alone cannot grant Master.
export const MASTER_ACCOUNT_ID="4d251122-5ebb-4ead-860f-47e3e2da94e3";
const MASTER_ACCOUNT_NAME="ThorsonDonnerfaust";
const ready=new WeakMap();
export async function ensureModeration(db){
 if(!db)throw Error("Spieldatenbank nicht verbunden.");
 if(!ready.has(db)){const p=db.batch([...schema.map(sql=>db.prepare(sql)),db.prepare("INSERT INTO axt_moderation_events(target_id,target_name,actor_id,actor_name,kind,action,value,until_ms,reason,at_ms) SELECT id,login_name,'master','Website-Master','role','role','master',0,'Vom Betreiber bestätigte feste Master-Kontobindung',? FROM accounts WHERE id=? AND login_name=? COLLATE NOCASE AND NOT EXISTS(SELECT 1 FROM axt_moderation_events WHERE target_id=? AND kind='role' AND value='master')").bind(Date.now(),MASTER_ACCOUNT_ID,MASTER_ACCOUNT_NAME,MASTER_ACCOUNT_ID)]);ready.set(db,p);p.catch(()=>ready.delete(db))}
 await ready.get(db);
}
const rows=async(db,sql,...params)=>(await db.prepare(sql).bind(...params).all()).results||[];
const rank={player:0,moderator:1,admin:2,master:3};
const timeoutMinutes=[5,15,30,60,180,1440],banMinutes=[60,1440,10080,43200,-1];
const validId=id=>typeof id==="string"&&/^[a-zA-Z0-9-]{1,80}$/.test(id);
const error=(status,message,code)=>({status,data:{error:message,...(code?{code}:{})}});
const ok=data=>({status:200,data});
function activeUntil(until,now){return until===-1?-1:Number.isSafeInteger(until)&&until>now?until:0}
function statusFrom(events,now){
 const role=events.find(e=>e.kind==="role"),timeout=events.find(e=>e.kind==="timeout"),ban=events.find(e=>e.kind==="ban");
 const isMaster=role?.value==="master",timeoutUntil=isMaster?0:activeUntil(timeout?.until_ms,now),banUntil=isMaster?0:activeUntil(ban?.until_ms,now);
 return {role:["moderator","admin","master"].includes(role?.value)?role.value:"player",timeoutUntil,banUntil,timeoutReason:timeoutUntil?timeout.reason:"",banReason:banUntil?ban.reason:""};
}
export async function moderationStatus(db,id,now=Date.now()){
 await ensureModeration(db);
 return statusFrom(await rows(db,"SELECT kind,value,until_ms,reason FROM axt_moderation_events WHERE target_id=? AND id IN (SELECT MAX(id) FROM axt_moderation_events WHERE target_id=? GROUP BY kind)",id,id),now);
}
export function banError(s){return {error:"Dein Konto ist "+(s.banUntil===-1?"dauerhaft":"bis "+new Date(s.banUntil).toLocaleString("de-DE",{timeZone:"Europe/Berlin"})+" Uhr")+" gesperrt."+(s.banReason?" Grund: "+s.banReason:""),code:"ACCOUNT_BANNED",until:s.banUntil}}
export function timeoutError(s){return {error:"Chat-Timeout bis "+new Date(s.timeoutUntil).toLocaleString("de-DE",{timeZone:"Europe/Berlin"})+" Uhr."+(s.timeoutReason?" Grund: "+s.timeoutReason:""),code:"CHAT_TIMEOUT",until:s.timeoutUntil}}
export const staffRole=role=>role==="admin"||role==="moderator"||role==="master";
export function queryOptions(url){const q=(url.searchParams.get("q")||"").trim().slice(0,24),n=Number(url.searchParams.get("page")||1);return {q,page:Number.isSafeInteger(n)&&n>=1&&n<=100000?n:1}}
const projectEvent=r=>({id:Number(r.id),targetId:r.target_id,targetName:r.target_name,actorName:r.actor_name,kind:r.kind,action:r.action,value:r.value,until:r.until_ms,reason:r.reason,at:r.at_ms});
// Decorate chat authors with the current server role. Never accept role tags from a message.
export async function rolesForPlayers(db,ids){
 await ensureModeration(db);const unique=[...new Set(ids.filter(validId))],out=Object.fromEntries(unique.map(id=>[id,"player"]));
 for(let i=0;i<unique.length;i+=75){const batch=unique.slice(i,i+75),slots=batch.map(()=>"?").join(",");const r=await rows(db,"SELECT target_id,value FROM axt_moderation_events WHERE id IN (SELECT MAX(id) FROM axt_moderation_events WHERE kind='role' AND target_id IN ("+slots+") GROUP BY target_id)",...batch);for(const row of r)if(staffRole(row.value))out[row.target_id]=row.value}
 return out;
}
export async function playerList(db,{q="",page=1}={},now=Date.now()){
 await ensureModeration(db);
 const size=30,where="WHERE instr(lower(login_name),lower(?))>0 OR ?=''";
 const [counts,match,accounts]=await Promise.all([
 db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN created_at >= datetime('now','-24 hours') THEN 1 ELSE 0 END),0) AS new24h FROM accounts").first(),
 db.prepare("SELECT COUNT(*) AS n FROM accounts "+where).bind(q,q).first(),
 rows(db,"SELECT id,login_name AS name,created_at FROM accounts "+where+" ORDER BY login_name COLLATE NOCASE,id LIMIT ? OFFSET ?",q,q,size,(page-1)*size)
 ]);
 const ids=accounts.map(a=>a.id);let all=[];
 if(ids.length){const slots=ids.map(()=>"?").join(",");all=await rows(db,"SELECT target_id,kind,value,until_ms,reason FROM axt_moderation_events WHERE id IN (SELECT MAX(id) FROM axt_moderation_events WHERE target_id IN ("+slots+") GROUP BY target_id,kind)",...ids)}
 return {total:Number(counts.total),new24h:Number(counts.new24h),matches:Number(match.n),page,pageSize:size,players:accounts.map(a=>({id:a.id,name:a.name,createdAt:a.created_at,...statusFrom(all.filter(r=>r.target_id===a.id),now)}))};
}
export async function auditList(db,{page=1,targetId=null}={}){
 await ensureModeration(db);const size=50,where=targetId?" WHERE target_id=?":"",params=targetId?[targetId]:[];
 const [count,events]=await Promise.all([db.prepare("SELECT COUNT(*) AS n FROM axt_moderation_events"+where).bind(...params).first(),rows(db,"SELECT id,target_id,target_name,actor_name,kind,action,value,until_ms,reason,at_ms FROM axt_moderation_events"+where+" ORDER BY id DESC LIMIT ? OFFSET ?",...params,size,(page-1)*size)]);
 return {events:events.map(projectEvent),page,pageSize:size,total:Number(count.n)};
}
export async function playerDetail(db,id,now=Date.now()){
 if(!validId(id))return error(400,"Ungültiger Spieler.");
 await ensureModeration(db);
 const target=await db.prepare("SELECT id,login_name AS name,created_at FROM accounts WHERE id=?").bind(id).first();if(!target)return error(404,"Spieler nicht gefunden.");
 const [s,audit]=await Promise.all([moderationStatus(db,id,now),auditList(db,{targetId:id})]);
 return ok({player:{id:target.id,name:target.name,createdAt:target.created_at,...s},audit:audit.events});
}
// Hierarchy is checked within the INSERT, not only before it. This prevents a
// concurrent demotion/ban of the actor or promotion of the target from creating
// an unauthorized event. Role assignment is exclusively a portal Master action.
const lastRole=id=>"COALESCE((SELECT value FROM axt_moderation_events WHERE target_id="+id+" AND kind='role' ORDER BY id DESC LIMIT 1),'player')";
const sqlRank=expr=>"CASE "+expr+" WHEN 'master' THEN 3 WHEN 'admin' THEN 2 WHEN 'moderator' THEN 1 ELSE 0 END";
export async function applyModeration(db,actor,body,now=Date.now()){
 await ensureModeration(db);
 if(!body||!validId(body.targetId)||!["role","timeout","untimeout","ban","unban"].includes(body.action))return error(400,"Ungültige Moderationsaktion.");
 const master=actor.master===true,targetId=body.targetId,action=body.action;
 if(!master&&(!validId(actor.id)||actor.id===targetId||action==="role"))return error(403,"Keine Berechtigung für diese Maßnahme.");
 const reason=typeof body.reason==="string"?body.reason.trim():"";
 if(reason.length<3||reason.length>250||/[\x00-\x1f\x7f]/.test(reason))return error(400,"Bitte eine Begründung mit 3–250 Zeichen eingeben.");
 const kind=action==="role"?"role":action==="timeout"||action==="untimeout"?"timeout":"ban";
 let value="",until=0;
 if(kind==="role"){if(!master||!["player","moderator","admin"].includes(body.role))return error(400,"Ungültige Rolle.");value=body.role}
 else if(action==="timeout"||action==="ban"){const mins=body.minutes;if(!(kind==="timeout"?timeoutMinutes:banMinutes).includes(mins))return error(400,"Ungültige Dauer.");until=mins===-1?-1:now+mins*60000}
 const target=await db.prepare("SELECT id FROM accounts WHERE id=?").bind(targetId).first();if(!target)return error(404,"Spieler nicht gefunden.");
 // Actor rank and ban status are read at mutation time from the DB. Do not retain client roles.
 const ar=sqlRank(lastRole("?")),tr=sqlRank(lastRole("a.id")),ab="COALESCE((SELECT until_ms FROM axt_moderation_events WHERE target_id=? AND kind='ban' ORDER BY id DESC LIMIT 1),0)";
 const minRank=kind==="ban"?2:1;
 const event=await db.prepare("INSERT INTO axt_moderation_events(target_id,target_name,actor_id,actor_name,kind,action,value,until_ms,reason,at_ms) SELECT a.id,a.login_name,?,?,?,?,?,?,?,? FROM accounts a WHERE a.id=? AND "+lastRole("a.id")+"<>'master' AND (?=1 OR (a.id<>? AND "+ar+">=? AND "+ar+">"+tr+" AND "+ab+"<>-1 AND "+ab+"<=? AND EXISTS(SELECT 1 FROM accounts WHERE id=?))) RETURNING id")
 .bind(master?"master":actor.id,master?"Website-Master":actor.name,kind,action,value,until,reason,now,targetId,master?1:0,actor.id||"",actor.id||"",minRank,actor.id||"",actor.id||"",actor.id||"",now,actor.id||"").first();
 if(!event)return error(403,"Keine Berechtigung für diese Maßnahme.");
 return ok({ok:true,eventId:Number(event.id),player:(await playerDetail(db,targetId,now)).data.player});
}
export function moderationAccountStatements(db,id){
 // Account deletion anonymizes the deleted account in the audit trail without
 // retaining account identifiers or exposing deleted-account sanction details.
 return [db.prepare("UPDATE axt_moderation_events SET target_id='',target_name='Gelöschtes Spielerkonto',reason='Grund entfernt: Konto gelöscht' WHERE target_id=?").bind(id),db.prepare("UPDATE axt_moderation_events SET actor_id='',actor_name='Gelöschtes Teamkonto' WHERE actor_id=?").bind(id)];
}
