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
  // Independent manager accounts: migrate old accounts once, without changing team profiles.
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS manager_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)))"),
    db.prepare("CREATE TABLE IF NOT EXISTS manager_sessions (token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES manager_accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS content_approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, entity TEXT NOT NULL, target_id INTEGER, action TEXT NOT NULL, label TEXT NOT NULL, payload TEXT NOT NULL, before_json TEXT NOT NULL, after_json TEXT NOT NULL, image_data TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', claim TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT, reviewer TEXT)"),
    db.prepare("CREATE INDEX IF NOT EXISTS approval_status ON content_approvals(status,id)"),
    db.prepare("INSERT OR IGNORE INTO manager_accounts(id,name,email,password_hash,active) SELECT a.id,t.name,a.email,a.password_hash,a.active FROM member_admins a JOIN team t ON t.id=a.team_id WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key='manager_migration_v1')"),
    db.prepare("INSERT OR IGNORE INTO manager_sessions(token_hash,account_id,expires_at) SELECT s.token_hash,s.account_id,s.expires_at FROM member_admin_sessions s JOIN manager_accounts a ON a.id=s.account_id WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key='manager_migration_v1')"),
    db.prepare("INSERT INTO settings(key,value) VALUES ('manager_migration_v1','1') ON CONFLICT(key) DO NOTHING")
  ]);
  // Fill missing editorial text once; preserve all existing content and visibility.
  await db.batch([
   db.prepare("UPDATE projects SET details=?,updated_at=CURRENT_TIMESTAMP WHERE slug=? AND trim(details)='' AND NOT EXISTS (SELECT 1 FROM settings WHERE key='editorial_projects_v1')").bind("Mafivera ist ein Strategiespiel rund um Wirtschaft, Produktion, Handel und den Aufbau einer eigenen Organisation. Spieler verwalten Ressourcen und Gebäude, entwickeln Produktionsketten und treffen wirtschaftliche Entscheidungen.\n\nIm Mittelpunkt stehen der langfristige Aufbau, die Zusammenarbeit innerhalb von Familien sowie der Handel mit anderen Spielern. Das Spiel ist als Android-Projekt entstanden. Feedback und Tests helfen uns, bestehende Funktionen weiterzuentwickeln und Fehler zu beheben.\n\nInformationen zum aktuellen Spielstand und zum Download werden auf dieser Projektseite vom Team gepflegt.","mafivera"),
   db.prepare("UPDATE projects SET details=?,updated_at=CURRENT_TIMESTAMP WHERE slug=? AND trim(details)='' AND NOT EXISTS (SELECT 1 FROM settings WHERE key='editorial_projects_v1')").bind("Vyrion ist unser mittelalterliches Minecraft-Projekt, das Drachen, gemeinschaftlichen Aufbau und eine von Spielern geprägte Wirtschaft miteinander verbindet. Die Welt ist für Minecraft Java mit NeoForge 1.21.1 konzipiert.\n\nGeplant ist eine geschützte zentrale Anlaufstelle mit Händlern und einem Marktplatz. In der Spielwelt können Spieler Ressourcen sammeln, bauen, handeln und eigene Abenteuer erleben. Drachen sind ein wesentlicher Teil des Spielkonzepts. Smaragde dienen als Handelswährung.\n\nVyrion befindet sich im Aufbau. Freigegebene Informationen zum Serverzugang, Regeln und weiteren Entwicklungen werden hier ergänzt.","vyrion"),
   db.prepare("INSERT INTO settings(key,value) VALUES ('editorial_projects_v1','1') ON CONFLICT(key) DO NOTHING")
  ]);
  const gameSeed="interactive_games_20261214";
  await db.batch([
    db.prepare("INSERT INTO projects(slug,category,name,description,details,status,url,sort_order,visible) SELECT ?,?,?,?,?,?,?,?,1 WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key=?) ON CONFLICT(slug) DO NOTHING").bind("axt-und-klaue","interactive","Axt & Klaue","Nordisches rundenbasiertes Strategiespiel mit steinernen Wikingerfiguren, Drachen und Schiffsgefechten.","Zwei Clans kämpfen um die Vorherrschaft auf einem 15 × 15 Felder großen Inselspielbrett. Erobere neutrale Figuren, transportiere Krieger auf Schiffen und setze deine Kriegsaxt strategisch ein. Die Android-Alpha enthält ein lokales Duell, ein 3D-Spielfeld und drehbare Kamera. Singleplayer, Online-Multiplayer und Cloudflare-Anbindung sind in Entwicklung.","Android-Alpha","https://github.com/donnerfaustsserverschmiede/Democrat---The-Game/releases",15,gameSeed),
    db.prepare("UPDATE projects SET sort_order=CASE slug WHEN 'mafivera' THEN 10 WHEN 'axt-und-klaue' THEN 15 WHEN 'vyrion' THEN 20 END WHERE category='interactive' AND slug IN ('mafivera','axt-und-klaue','vyrion') AND NOT EXISTS (SELECT 1 FROM settings WHERE key=?)").bind(gameSeed),
    db.prepare("INSERT INTO settings(key,value) VALUES (?, '1') ON CONFLICT(key) DO NOTHING").bind(gameSeed)
  ]);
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
async function derive(password,salt){
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 return hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode(salt),iterations:100000},key,256));
}
async function passwordHash(password){const salt=hex(crypto.getRandomValues(new Uint8Array(24)));return "pbkdf2$"+salt+"$"+await derive(password,salt);}
async function verify(password,stored){
 const parts=stored.split("$");const actual=parts[0]==="pbkdf2"&&parts.length===3?await derive(password,parts[1]):await hash("df-member-v1:"+password);
 const expected=parts[0]==="pbkdf2"?parts[2]:stored;
 if(!expected||expected.length!==actual.length)return false;
 let diff=0;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);return diff===0;
}
export async function memberLogin(db,email,password){
 const row=await db.prepare("SELECT id,password_hash FROM manager_accounts WHERE email=? AND active=1").bind(email).first();
 if(!row||!await verify(password,row.password_hash))return null;
 return row.id;
}
export async function memberActor(db,tokenHash,now){
 const row=await db.prepare("SELECT a.email FROM manager_sessions s JOIN manager_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>? AND a.active=1").bind(tokenHash,now).first();
 return row?.email||null;
}
export async function listAccounts(db){
 return (await db.prepare("SELECT id,name,email,active,'manager' AS position FROM manager_accounts ORDER BY name,id").all()).results;
}
export async function changeAccount(env,actor,body){
 if(!isOwner(actor,env))return {status:403,error:"Nur der Master verwaltet Manager-Zugänge."};
 const db=env.DB,id=body.id??null;
 if(id!==null&&(!Number.isSafeInteger(id)||id<=0))return {status:400,error:"Ungültige ID."};
 if(body.action==="delete"){
  if(!id)return {status:400,error:"ID fehlt."};
  await db.batch([db.prepare("DELETE FROM manager_sessions WHERE account_id=?").bind(id),db.prepare("DELETE FROM manager_accounts WHERE id=?").bind(id),db.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,'delete','manager_accounts',?)").bind(actor,String(id))]);return {ok:true};
 }
 if(body.action!=="save")return {status:400,error:"Ungültige Aktion."};
 const v=body.values||{},email=typeof v.email==="string"?v.email.trim().toLowerCase():"",name=typeof v.name==="string"?v.name.trim():"",password=v.password;
 if(!name||name.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||isOwner(email,env)||v.position!=="manager"||typeof v.active!=="boolean")return {status:400,error:"Name, E-Mail und Manager-Position prüfen."};
 if(typeof password!=="string"||(!id||password)&&(password.length<12||password.length>1024))return {status:400,error:"Passwort muss mindestens 12 Zeichen enthalten."};
 const old=id?await db.prepare("SELECT id FROM manager_accounts WHERE id=?").bind(id).first():null;if(id&&!old)return {status:404,error:"Konto nicht gefunden."};
 let q;
 if(!id)q=db.prepare("INSERT INTO manager_accounts(name,email,password_hash,active) VALUES (?,?,?,?)").bind(name,email,await passwordHash(password),Number(v.active));
 else if(password)q=db.prepare("UPDATE manager_accounts SET name=?,email=?,password_hash=?,active=? WHERE id=?").bind(name,email,await passwordHash(password),Number(v.active),id);
 else q=db.prepare("UPDATE manager_accounts SET name=?,email=?,active=? WHERE id=?").bind(name,email,Number(v.active),id);
 const batch=[q];if(id)batch.push(db.prepare("DELETE FROM manager_sessions WHERE account_id=?").bind(id));
 batch.push(db.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,?,'manager_accounts',?)").bind(actor,id?"update":"create",id?String(id):null));
 await db.batch(batch);return {ok:true};
}
