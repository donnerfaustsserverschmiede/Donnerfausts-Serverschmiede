import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import worker from "../worker.js";
import html from "../public-html.js";
const origin="https://donnerfausts-interactive.donnergardfollowers.workers.dev";
test("HTML source matches embedded public page",()=>assert.equal(html,readFileSync(new URL("../index.html",import.meta.url),"utf8")));
test("home and game routes work even when ASSETS and DB are absent",async()=>{for(const path of ["/","/interactive","/interactive/mafivera","/interactive/axt-und-klaue","/interactive/vyrion"]){const res=await worker.fetch(new Request(origin+path),{});assert.equal(res.status,200);assert.match(res.headers.get("content-type"),/text\/html/);assert.match(await res.text(),/Donnerfaust/);}});
test("throwing asset binding does not affect public HTML",async()=>{const res=await worker.fetch(new Request(origin),{ASSETS:{fetch(){throw Error("unavailable")}}});assert.equal(res.status,200);});
test("HEAD works without a body",async()=>{const res=await worker.fetch(new Request(origin,{method:"HEAD"}),{});assert.equal(res.status,200);assert.equal(await res.text(),"");});
test("version and health remain separate",async()=>{const version=await worker.fetch(new Request(origin+"/api/version"),{});assert.equal((await version.json()).version,"2.9.10");const health=await worker.fetch(new Request(origin+"/api/health"),{});assert.equal(health.status,503);});
test("admin assets cannot be read without authentication",async()=>{const res=await worker.fetch(new Request(origin+"/admin/mafivera/assets/mafivera-developer.js"),{});assert.equal(res.status,401);});
test("Mafivera website links to itch.io and old download redirects to the store",async()=>{assert.match(html,/external\("Auf itch\.io herunterladen","https:\/\/tdonnerfaust\.itch\.io\/mafivera"/);const res=await worker.fetch(new Request(origin+"/api/download/mafivera"),{});assert.equal(res.status,302);assert.equal(res.headers.get("location"),"https://tdonnerfaust.itch.io/mafivera");assert.equal(res.headers.get("cache-control"),"no-store");});

import {validateAxtAction} from "../axt-admin.js";
test("Axt developer routes require authentication",async()=>{for(const path of ["/admin/axt-und-klaue","/admin/axt-und-klaue/ui.js","/admin/axt-und-klaue/api"]){const res=await worker.fetch(new Request(origin+path),{});assert.equal(res.status,401);}});
test("Axt validates admin inputs and rejects player tracking actions",()=>{assert.equal(validateAxtAction({action:"control",maintenance:true,message:"Test"}).maintenance,true);assert.throws(()=>validateAxtAction({action:"player_tracking"}));assert.throws(()=>validateAxtAction({action:"modes",single:"yes",multi:true,private:true}));assert.throws(()=>validateAxtAction({action:"announce",title:"",description:"x"}));});

test("developer embeds are master-protected and only frameable by their own origin",async()=>{
 const env={ADMIN_PASSWORD:"test-only-password-123",DB:{prepare(){return {bind(){return this},async first(){return {expires_at:9999999999}}}}}};
 const options={headers:{Cookie:"__Host-df_session="+"a".repeat(64)}};
 const admin=await worker.fetch(new Request(origin+"/admin",options),env);assert.equal(admin.status,200);assert.match(admin.headers.get("content-security-policy"),/frame-src 'self'/);const page=await admin.text();assert.match(page,/data-src="\/admin\/mafivera\/embed"/);assert.match(page,/data-src="\/admin\/axt-und-klaue\/embed"/);assert.doesNotMatch(page,/Entwicklertool öffnen →/);
 for(const slug of ["mafivera","axt-und-klaue"]){const path="/admin/"+slug;const unauth=await worker.fetch(new Request(origin+path+"/embed"),{});assert.equal(unauth.status,401);const embed=await worker.fetch(new Request(origin+path+"/embed",options),env);assert.equal(embed.status,200);assert.match(embed.headers.get("content-security-policy"),/frame-ancestors 'self'/);assert.match(await embed.text(),/embed-size\.js/);const direct=await worker.fetch(new Request(origin+path,options),env);assert.match(direct.headers.get("content-security-policy"),/frame-ancestors 'none'/);}
});

import {isAllowedMafiveraRpc} from "../mafivera-proxy.js";
test("Mafivera proxy denies anonymous callers and arbitrary RPCs",async()=>{assert.equal(isAllowedMafiveraRpc("mtrw_master_developer_metrics"),true);assert.equal(isAllowedMafiveraRpc("mtrw_developer_session_open"),false);assert.equal(isAllowedMafiveraRpc("arbitrary_rpc"),false);for(const route of ["connect","rpc"]){const res=await worker.fetch(new Request(origin+"/admin/mafivera/"+route,{method:"POST",body:"{}"}),{});assert.equal(res.status,401);}});


import {axtOnlineStatus,axtPublicConfig,axtPublicStatus} from "../axt-admin.js";
test("Axt health uses real availability and distinguishes verified live control",async()=>{
 const c={maintenance:false,maintenanceMessage:"",modes:{single:true,multi:true,private:true}};
 const healthy={ok:true,clans:1,stats:{active:1,completed:3,decisive:2,draws:1},control:{connected:true,maintenanceRequested:false,maintenanceMessage:"",plannedModes:c.modes}};
 const withHealth=x=>({AXT_GAME:{fetch:async req=>{assert.equal(new URL(req.url).pathname,"/api/health");return Response.json(x)}}});
 let status=await axtOnlineStatus(withHealth(healthy),c);
 assert.equal(status.connected,true);assert.equal(status.controlConnected,true);assert.deepEqual(status.stats,healthy.stats);
 status=await axtOnlineStatus(withHealth({ok:true,clans:1}),c);assert.equal(status.connected,true);assert.equal(status.controlConnected,false);assert.equal(status.stats,null);
 status=await axtOnlineStatus(withHealth(healthy),{...c,maintenance:true});assert.equal(status.controlConnected,false);
 status=await axtOnlineStatus(withHealth({ok:true,clans:0}),c);assert.equal(status.connected,false);
 status=await axtOnlineStatus({AXT_GAME:{fetch:async()=>{throw Error("offline")}}},c);assert.equal(status.connected,false);
});
test("Axt config route is non-recursive and public status verifies actual health",async()=>{
 const DB={async batch(){},prepare(sql){return {async all(){return {results:sql.includes("axt_admin_config")?[{key:"maintenance",value:"true"}]:[]}}}}};
 const req=new Request(origin+"/api/game-config/axt-und-klaue");
 const cfg=await (await axtPublicConfig(req,{DB,AXT_GAME:{fetch(){throw Error("must not call game")}}})).json();
 assert.equal(cfg.maintenanceRequested,true);assert.equal(cfg.plannedModes.multi,true);
 const status=await (await axtPublicStatus(req,{DB,AXT_GAME:{fetch:async()=>Response.json({ok:true,clans:1,control:{connected:true,...cfg}})}})).json();
 assert.equal(status.onlineConnected,true);assert.equal(status.controlConnected,true);
});


import { DatabaseSync } from "node:sqlite";
import { axtPlayers,axtPlayerSummary,playerQuery } from "../axt-players.js";
import { githubTotal,githubObservation,itchTotals,metricFromSamples,collectDownloads,downloadMetrics } from "../download-metrics.js";
function sqliteD1(){
 const sql=new DatabaseSync(":memory:");
 const db={prepare(query){let args=[];const stmt=()=>sql.prepare(query);return {bind(...values){args=values;return this},async first(){return stmt().get(...args)||null},async all(){return {results:stmt().all(...args)}},async run(){return stmt().run(...args)}}},async batch(statements){for(const statement of statements)await statement.run()}};
 return {db,sql};
}
test("Axt player overview selects only names and registration dates, filters and paginates",async()=>{
 const {db,sql}=sqliteD1();
 sql.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY, login_name TEXT, email TEXT, password_hash TEXT, password_salt TEXT, profile_json TEXT, created_at TEXT)");
 const add=sql.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)");
 add.run("1","Donnerfaust","private@example.invalid","secret-hash","salt","{}",new Date().toISOString().slice(0,19).replace("T"," "));
 add.run("2","Ragnar","private2@example.invalid","secret-hash","salt","{}","2020-01-01 00:00:00");
 for(let i=3;i<=33;i++)add.run(String(i),"Test"+i,"x","x","x","{}","2020-01-01 00:00:00");
 assert.deepEqual(await axtPlayerSummary({AXT_DB:db}),{total:33,new24h:1});
 let d=await axtPlayers({AXT_DB:db},{q:"DONNER",page:1});
 assert.equal(d.matches,1);assert.equal(d.players[0].name,"Donnerfaust");assert.deepEqual(Object.keys(d.players[0]).sort(),["createdAt","name"]);
 assert.equal((await axtPlayers({AXT_DB:db},{page:1})).players.length,30);
 assert.equal((await axtPlayers({AXT_DB:db},{page:2})).players.length,3);
 assert.equal((await axtPlayers({AXT_DB:db},{q:"%' OR 1=1 --",page:1})).matches,0);
 assert.deepEqual(playerQuery(new URL(origin+"/?page=-2&q=%20Ragnar%20")),{q:"Ragnar",page:1});
 assert.equal(await axtPlayerSummary({}),null);
 sql.close();
});
test("private player and download statistics routes reject anonymous access",async()=>{
 for(const route of ["/admin/axt-und-klaue/players","/admin/mafivera/download-metrics"]){
  const res=await worker.fetch(new Request(origin+route),{});assert.equal(res.status,401);
 }
 const authDB={prepare(){return {bind(){return this},async first(){return {expires_at:9999999999}}}}};
 const req=new Request(origin+"/admin/axt-und-klaue/players",{headers:{Cookie:"__Host-df_session="+"a".repeat(64)}});
 const unavailable=await worker.fetch(req,{DB:authDB,ADMIN_PASSWORD:"test-only-password-123"});
 assert.equal(unavailable.status,503);assert.equal(unavailable.headers.get("cache-control"),"no-store");
});
test("download counts use provider totals across APK releases, not ZIPs or visits",async()=>{
 const real=globalThis.fetch;
 try{
  globalThis.fetch=async (url,options)=>{
   if(String(url).includes("api.itch.io")){
    assert.equal(options.headers.Authorization,"Bearer TEST_KEY");
    return Response.json({games:[{url:"https://tdonnerfaust.itch.io/mafivera",downloads_count:9,views_count:200},{url:"https://tdonnerfaust.itch.io/axt-und-klaue/",downloads_count:4}]});
   }
   const page=new URL(url).searchParams.get("page")||"1";
   if(page==="1")return Response.json([{tag_name:"android-alpha-1",assets:[{name:"Axt-und-Klaue.apk",download_count:10},{name:"update.json",download_count:1000}]},{tag_name:"game-content",assets:[{name:"Axt-und-Klaue.apk",download_count:400}]}],{headers:{Link:'<https://api.github.com/next>; rel="next"'}});
   return Response.json([{tag_name:"android-beta-2",assets:[{name:"Axt-und-Klaue.apk",download_count:8}]},{tag_name:"android-current",assets:[{name:"Axt-und-Klaue.apk",download_count:4}]},{tag_name:"android-beta-test",draft:true,assets:[{name:"Axt-und-Klaue.apk",download_count:100}]}]);
  };
  assert.equal(await githubTotal(),22);
  assert.deepEqual(await itchTotals({ITCH_API_KEY:"TEST_KEY"}),{"mafivera-itch":9,"axt-itch":4});
  assert.deepEqual(await itchTotals({}),{});
 }finally{globalThis.fetch=real}
});
test("24h metrics require a matching baseline and distinguish zero, missing, stale and resets",()=>{
 const now=Date.now(),day=86400000;
 assert.equal(metricFromSamples({slot:now,total:8},{slot:now-day,total:3},now).last24h,5);
 assert.equal(metricFromSamples({slot:now,total:0},{slot:now-day,total:0},now).last24h,0);
 assert.equal(metricFromSamples({slot:now,total:8},null,now).last24h,null);
 assert.equal(metricFromSamples({slot:now,total:8},{slot:now-day+1,total:3},now).last24h,null);
 assert.equal(metricFromSamples({slot:now,total:2},{slot:now-day,total:3},now).last24h,null);
 assert.equal(metricFromSamples({slot:now-3600000,total:2},{slot:now-3600000-day,total:1},now).last24h,null);
 assert.equal(metricFromSamples(null,null,now).total,null);
});
test("scheduled snapshots persist only aggregate counts, support both stores and do not duplicate samples",async()=>{
 const real=globalThis.fetch,{db,sql}=sqliteD1();const slot=Math.floor(Date.now()/900000)*900000,day=86400000;
 let gh=12,mf=2,ax=3;
 globalThis.fetch=async url=>String(url).includes("api.itch.io")?Response.json({games:[{url:"https://tdonnerfaust.itch.io/mafivera",downloads_count:mf},{url:"https://tdonnerfaust.itch.io/axt-und-klaue",downloads_count:ax}]}):Response.json([{tag_name:"android-beta-1",assets:[{name:"Axt-und-Klaue.apk",download_count:gh}]}]);
 try{
  const env={DB:db,ITCH_API_KEY:"TEST_KEY"};
  await collectDownloads(env,slot-day);
  gh=18;mf=7;ax=4;
  await collectDownloads(env,slot);await collectDownloads(env,slot);
  const a=await downloadMetrics(env,"axt-und-klaue",slot);assert.equal(a.total,22);assert.equal(a.last24h,7);
  const m=await downloadMetrics(env,"mafivera",slot);assert.equal(m.total,7);assert.equal(m.last24h,5);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM game_download_samples").get().n,6);
 }finally{globalThis.fetch=real;sql.close()}
});

test("Axt website links to itch.io and old download redirects to the store",async()=>{assert.match(html,/external\("Android herunterladen \(itch.io\)","https:\/\/tdonnerfaust\.itch\.io\/axt-und-klaue"/);assert.doesNotMatch(html,/Alle Testversionen/);const res=await worker.fetch(new Request(origin+"/api/download/axt-und-klaue"),{});assert.equal(res.status,302);assert.equal(res.headers.get("location"),"https://tdonnerfaust.itch.io/axt-und-klaue");assert.equal(res.headers.get("cache-control"),"no-store");});

test("Only the Website Master can manage ingame player roles, timeouts and bans; game measures appear in the same audit",async()=>{
 const {db,sql}=sqliteD1();const M=await import("../axt-moderation.js");
 try{
  sql.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY, login_name TEXT, email TEXT, password_hash TEXT, password_salt TEXT, profile_json TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)");
  for(const id of ["mod","admin","p"])sql.prepare("INSERT INTO accounts(id,login_name,email,password_hash,password_salt,profile_json) VALUES(?,?,?,?,?,?)").run(id,"Name "+id,"secret@example.invalid","hidden","hidden","{}");
  const authDB={prepare(){return {bind(){return this},async first(){return {expires_at:9999999999}}}}};
  const env={DB:authDB,AXT_DB:db,ADMIN_PASSWORD:"test-only-password-123"};
  const opts={headers:{Cookie:"__Host-df_session="+"a".repeat(64)}};
  const request=async(route,body,auth=true,csrf=true)=>{const headers=auth?{...opts.headers}:{};if(body&&csrf)Object.assign(headers,{Origin:origin,"X-DF-Admin":"1","Content-Type":"application/json"});const r=await worker.fetch(new Request(origin+"/admin/axt-und-klaue/"+route,{method:body?"POST":"GET",headers,...(body?{body:JSON.stringify(body)}:{})}),env);return {status:r.status,data:await r.json()}};
  assert.equal((await request("moderation-audit",null,false)).status,401);
  assert.equal((await request("moderation",{action:"role",targetId:"mod",role:"moderator",reason:"Team ernannt"},true,false)).status,403);
  assert.equal((await request("moderation",{action:"role",targetId:"mod",role:"moderator",reason:"Team ernannt"})).status,200);
  assert.equal((await request("moderation",{action:"role",targetId:"admin",role:"admin",reason:"Team ernannt"})).status,200);
  assert.equal((await M.applyModeration(db,{id:"mod",name:"Name mod"},{action:"timeout",targetId:"p",minutes:15,reason:"Spam"})).status,200);
  const list=await request("players?q=Name");assert.equal(list.status,200);assert.equal(list.data.players.find(p=>p.id==="mod").role,"moderator");assert.ok(list.data.players.find(p=>p.id==="p").timeoutUntil>0);assert.equal(list.data.players[0].email,undefined);
  const read=await request("moderation-audit");assert.equal(read.data.total,3);assert.equal(read.data.events[0].actorName,"Name mod");assert.equal(read.data.events[0].targetName,"Name p");assert.equal(read.data.events[0].reason,"Spam");
  assert.equal((await request("moderation",{action:"ban",targetId:"p",minutes:-1,reason:"Schwerer Regelverstoß"})).status,200);
  assert.equal((await request("moderation?id=p")).data.player.banUntil,-1);
  assert.equal((await request("moderation",{action:"unban",targetId:"p",reason:"Sperre geprüft"})).status,200);
  assert.equal((await request("moderation?id=p")).data.player.banUntil,0);
  assert.equal((await request("moderation-audit")).data.total,5);
 }finally{sql.close()}
});

test("Axt Android, iOS and browser entry points use the existing production server and store",()=>{assert.match(html,/external\("Im Browser spielen \(PC\)","\/axt-und-klaue"/);assert.match(html,/external\("iPhone \/ iPad installieren","\/axt-und-klaue\/ios"/);assert.match(html,/Android herunterladen \(itch.io\)/);assert.doesNotMatch(html,/PC-App installieren|\?install=1/);assert.match(html,/ANDROID · iOS · BROWSER · CROSSPLAY/);});

test("branded game launch aliases preserve the original game origin and never redirect to user-supplied URLs",async()=>{
 const target="https://axt-und-klaue.donnergardfollowers.workers.dev/";
 for(const [path,destination] of [["/axt-und-klaue",target],["/axt-und-klaue/",target],["/axt-und-klaue/ios",target+"?install=ios"]]){
  for(const method of ["GET","HEAD"]){
   const res=await worker.fetch(new Request(origin+path+"?next=https://example.invalid",{method}),{});
   assert.equal(res.status,302);assert.equal(res.headers.get("location"),destination);assert.equal(res.headers.get("cache-control"),"no-store");
  }
 }
 assert.equal((await worker.fetch(new Request(origin+"/axt-und-klaue",{method:"POST"}),{})).status,405);
 assert.equal((await worker.fetch(new Request(origin+"/axt-und-klaue/other"),{})).status,404);
});

 test("download dashboard falls back to actual GitHub counts when history storage is unavailable",async()=>{const real=globalThis.fetch;try{globalThis.fetch=async()=>Response.json([{tag_name:"android-current",assets:[{name:"Axt-und-Klaue.apk",download_count:4}]}]);const m=await downloadMetrics({DB:{prepare(){throw Error("storage unavailable")}}},"axt-und-klaue");assert.equal(m.total,4);assert.equal(m.last24h,null);assert.equal(m.sources[0].total,4)}finally{globalThis.fetch=real}});

test("independent snapshot keeps its actual measurement time when direct GitHub is unavailable",async()=>{const real=globalThis.fetch;try{const now=Date.parse("2026-12-17T02:05:00Z");globalThis.fetch=async url=>String(url).includes("raw.githubusercontent.com")?Response.json({total:201,asOf:"2026-12-17T00:58:31.034Z"}):new Response("",{status:503});const obs=await githubObservation(now);assert.equal(obs.total,201);assert.equal(obs.slot,Date.parse("2026-12-17T00:45:00Z"));assert.equal(metricFromSamples(obs,null,now).stale,true);}finally{globalThis.fetch=real}});

test("first-installation totals count timestamps directly, including zero on the first day",async()=>{const {installationSummary}=await import("../installation-metrics.js");const {db,sql}=sqliteD1();const now=Date.now();try{assert.deepEqual(await installationSummary({AXT_DB:db},now),{total:0,last24h:0});sql.prepare("INSERT INTO axt_installations(installation_hash,first_seen_at) VALUES (?,?)").run("old",now-86400001);sql.prepare("INSERT INTO axt_installations(installation_hash,first_seen_at) VALUES (?,?)").run("new",now-1000);assert.deepEqual(await installationSummary({AXT_DB:db},now),{total:2,last24h:1});assert.deepEqual(await installationSummary({},now),{total:null,last24h:null})}finally{sql.close()}});
test("Axt active-player metric uses distinct accounts with recent foreground activity, not registrations or installations",async()=>{
 const {activePlayerSummary,playersWithActivity}=await import('../activity-metrics.js');const {db,sql}=sqliteD1(),now=200000000;
 try{
  sql.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY); INSERT INTO accounts VALUES ('a'),('b'),('c'),('d'); CREATE TABLE account_sessions(token_hash TEXT PRIMARY KEY,account_id TEXT,expires_at INTEGER); CREATE TABLE axt_player_presence(token_hash TEXT,client_id TEXT,seq INTEGER,active INTEGER,last_seen_at INTEGER)");
  assert.equal(await activePlayerSummary({AXT_DB:db},now),0);
  const add=sql.prepare('INSERT INTO axt_player_activity VALUES (?,?)');add.run('a',now-2000);add.run('b',now-86400001);add.run('c',now-1000);
  assert.equal(await activePlayerSummary({AXT_DB:db},now),2);
  sql.prepare('UPDATE axt_player_activity SET last_active_at=? WHERE account_id=?').run(now,'a');assert.equal(await activePlayerSummary({AXT_DB:db},now),2);
  sql.exec("INSERT INTO account_sessions VALUES ('s','a',300000000),('t','b',300000000); INSERT INTO axt_player_presence VALUES ('s','app',1,1,199999000),('t','app',1,1,199900000)");
  assert.deepEqual((await playersWithActivity({AXT_DB:db},[{id:'a'},{id:'b'},{id:'c'}],now)).map(p=>p.active),[true,false,false]);
  assert.equal(await activePlayerSummary({},now),null);
  assert.match(readFileSync(new URL('../axt-admin.js',import.meta.url),'utf8'),/Aktive Spieler \(24 Std\.\)/);
 }finally{sql.close()}
});
