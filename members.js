// Separate account credentials from public team profiles.
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
const hash=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
export const isOwner=(email,env)=>email===(env.ADMIN_EMAIL||"donnerfaustsserverschmiede@gmail.com").trim().toLowerCase();
let ready;
export async function ensureV2(db){
 if(ready)return ready;
 ready=(async()=>{
  for(const [table,column,decl] of [["servers","category","TEXT NOT NULL DEFAULT 'serverschmiede'"],["servers","discord_url","TEXT NOT NULL DEFAULT ''"],["projects","category","TEXT NOT NULL DEFAULT 'interactive'"],["projects","discord_url","TEXT NOT NULL DEFAULT ''"],["servers","details","TEXT NOT NULL DEFAULT ''"],["projects","details","TEXT NOT NULL DEFAULT ''"],["servers","server_type","TEXT NOT NULL DEFAULT ''"],["servers","port","INTEGER"],["servers","project_slug","TEXT NOT NULL DEFAULT ''"]]){
   const cols=await db.prepare("PRAGMA table_info("+table+")").all();
   if(!cols.results.some(c=>c.name===column)){
    try{await db.prepare("ALTER TABLE "+table+" ADD COLUMN "+column+" "+decl).run();}
    catch(e){const again=await db.prepare("PRAGMA table_info("+table+")").all();if(!again.results.some(c=>c.name===column))throw e;}
   }
  }
  await db.batch([
   db.prepare("CREATE TABLE IF NOT EXISTS community_groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', invite_url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
   db.prepare("CREATE TABLE IF NOT EXISTS community_hubs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', invite_url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
   db.prepare("CREATE TABLE IF NOT EXISTS community_other (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', invite_url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
   db.prepare("CREATE TABLE IF NOT EXISTS service_prices (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
   db.prepare("CREATE TABLE IF NOT EXISTS member_admins (id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL UNIQUE REFERENCES team(id) ON DELETE CASCADE, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)))"),
   db.prepare("CREATE TABLE IF NOT EXISTS member_admin_sessions (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES member_admins(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)")
  ]);
  await db.prepare("UPDATE servers SET server_type=CASE WHEN lower(game) LIKE '%minecraft%' THEN 'minecraft' WHEN lower(game)='discord' OR (category='serverschmiede' AND coalesce(address,'')='') THEN 'discord' ELSE 'gameserver' END WHERE server_type=''").run();
  // One-time cleanup of untouched sample entries. Never seed server listings again.
  const cleanupKey="remove_unused_server_examples_v1";
  await db.batch([
   db.prepare("DELETE FROM servers WHERE category='serverschmiede' AND server_type='discord' AND ((name='Donnerfaust Interactive' AND sort_order=20) OR (name='Vyrion' AND sort_order=30)) AND game='Discord' AND description='' AND details='' AND discord_url='' AND address='' AND port IS NULL AND url='' AND image_url='' AND project_slug='' AND status='unbekannt' AND EXISTS (SELECT 1 FROM settings WHERE key='community_seed_20261213') AND NOT EXISTS (SELECT 1 FROM settings WHERE key=?)").bind(cleanupKey),
   db.prepare("INSERT INTO settings(key,value) VALUES (?, '1') ON CONFLICT(key) DO NOTHING").bind(cleanupKey)
  ]);
  const priceSeed="service_seed_20261213";
  const services=[
    ["Server Development","Strukturen, Rollen, Rechte, Kategorien und Kanäle für deinen Discord."],
    ["Discord Bots","Individuelle Bots und Automatisierungen nach deinen Anforderungen."],
    ["Ticket-Systeme","Support-Abläufe für Anfragen, Aufträge und Community-Support."],
    ["Rollen & Rechte","Berechtigungen für Team, Moderation und Community."],
    ["Automatisierung","Wiederkehrende Abläufe direkt in Discord vereinfachen."],
    ["Individuelle Lösungen","Individuelle technische Lösungen für dein Projekt."]
  ];
  await db.batch([
   ...services.map(([name,description],i)=>db.prepare("INSERT INTO service_prices(name,description,sort_order,visible) SELECT ?,?,?,1 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?) AND NOT EXISTS (SELECT 1 FROM service_prices WHERE lower(name)=lower(?))").bind(name,description,(i+1)*10,priceSeed,name)),
   db.prepare("INSERT INTO settings(key,value) VALUES (?, '1') ON CONFLICT(key) DO NOTHING").bind(priceSeed)
  ]);
 })();
 try{await ready;}catch(e){ready=null;throw e;}
}
export async function memberLogin(db,email,password){
 const row=await db.prepare("SELECT id,password_hash FROM member_admins WHERE email=? AND active=1").bind(email).first();
 if(!row)return null;
 const supplied=await hash("df-member-v1:"+password);
 let diff=0;for(let i=0;i<64;i++)diff|=supplied.charCodeAt(i)^row.password_hash.charCodeAt(i);
 return diff===0?row.id:null;
}
export async function memberActor(db,tokenHash,now){
 const row=await db.prepare("SELECT a.email FROM member_admin_sessions s JOIN member_admins a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>? AND a.active=1").bind(tokenHash,now).first();
 return row?.email||null;
}
export async function listAccounts(db){
 return (await db.prepare("SELECT a.id,a.team_id,a.email,a.active,t.name FROM member_admins a JOIN team t ON t.id=a.team_id ORDER BY t.name").all()).results;
}
export async function changeAccount(env,actor,body){
 if(!isOwner(actor,env))return {status:403,error:"Nur die Hauptadministration verwaltet Zugänge."};
 const db=env.DB,id=body.id??null;
 if(id!==null&&(!Number.isSafeInteger(id)||id<=0))return {status:400,error:"Ungültige ID."};
 if(body.action==="delete"){
  if(!id)return {status:400,error:"ID fehlt."};
  await db.batch([db.prepare("DELETE FROM member_admins WHERE id=?").bind(id),db.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,'delete','member_admins',?)").bind(actor,String(id))]);
  return {ok:true};
 }
 if(body.action!=="save")return {status:400,error:"Ungültige Aktion."};
 const v=body.values||{},email=typeof v.email==="string"?v.email.trim().toLowerCase():"",teamId=v.team_id;
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||isOwner(email,env)||!Number.isSafeInteger(teamId)||teamId<=0||typeof v.active!=="boolean"||typeof v.reset_password!=="boolean")return {status:400,error:"Teammitglied, E-Mail und Optionen prüfen."};
 const team=await db.prepare("SELECT id FROM team WHERE id=?").bind(teamId).first();if(!team)return {status:400,error:"Teammitglied zuerst anlegen."};
 const old=id?await db.prepare("SELECT id FROM member_admins WHERE id=?").bind(id).first():null;if(id&&!old)return {status:404,error:"Konto nicht gefunden."};
 // 192 bits of random entropy; password only returned once, hash only in D1.
 const password=(!id||v.reset_password)?hex(crypto.getRandomValues(new Uint8Array(24))):null;
 let q;
 if(!id)q=db.prepare("INSERT INTO member_admins(team_id,email,password_hash,active) VALUES (?,?,?,?)").bind(teamId,email,await hash("df-member-v1:"+password),Number(v.active));
 else if(password)q=db.prepare("UPDATE member_admins SET team_id=?,email=?,password_hash=?,active=? WHERE id=?").bind(teamId,email,await hash("df-member-v1:"+password),Number(v.active),id);
 else q=db.prepare("UPDATE member_admins SET team_id=?,email=?,active=? WHERE id=?").bind(teamId,email,Number(v.active),id);
 const batch=[q];if(id)batch.push(db.prepare("DELETE FROM member_admin_sessions WHERE account_id=?").bind(id));
 batch.push(db.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,?,'member_admins',?)").bind(actor,id?"update":"create",id?String(id):null));
 await db.batch(batch);return {ok:true,...(password?{generatedPassword:password}:{})};
}
