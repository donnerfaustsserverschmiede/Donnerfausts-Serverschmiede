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
test("version and health remain separate",async()=>{const version=await worker.fetch(new Request(origin+"/api/version"),{});assert.equal((await version.json()).version,"2.9.5");const health=await worker.fetch(new Request(origin+"/api/health"),{});assert.equal(health.status,503);});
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
