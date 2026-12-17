import publicHtml from "./public-html.js";
import {mediaRoute} from "./media.js";
import {publicContent,adminRoute} from "./content-admin.js";
import adminHtml from "./admin-ui.js";
import {mafiveraAdmin} from "./mafivera-admin.js";
import {axtAdmin,axtPublicStatus,axtPublicConfig} from "./axt-admin.js";
import {gameRoute} from "./game-downloads.js";
import {installationSummary} from "./installation-metrics.js";
import {collectDownloads,downloadMetrics} from "./download-metrics.js";
// Fixed, additive schema initialization. No request data enters SQL.
const schema = [
  "CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sort_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)))",
  "CREATE TABLE IF NOT EXISTS team (id INTEGER PRIMARY KEY, name TEXT NOT NULL, role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL, description TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS servers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'unbekannt', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS partners (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS news (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', published_at TEXT, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
  "CREATE INDEX IF NOT EXISTS team_visible_order ON team(visible, sort_order, id)",
  "CREATE INDEX IF NOT EXISTS audit_created ON audit_log(created_at)"
];
const roles = ["Gründer & Projektleitung","Stellvertretende Leitung","Entwickler","Serveradministrator","Community-Manager","Moderator","Supporter","Tester"];
const countSql = "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('roles','team','servers','projects','partners','news','settings','audit_log')";
async function ensureSchema(db) {
  const count = await db.prepare(countSql).first();
  if (Number(count?.n) === 8) {
    const version = await db.prepare("SELECT value FROM settings WHERE key = 'schema_version'").first();
    if (version?.value === "1") return;
  }
  const statements = schema.map(sql => db.prepare(sql));
  roles.forEach((name, i) => statements.push(db.prepare("INSERT INTO roles(name, sort_order) VALUES (?, ?) ON CONFLICT(name) DO NOTHING").bind(name, i * 10)));
  statements.push(db.prepare("INSERT INTO projects(slug,name,description,sort_order) VALUES (?,?,?,?) ON CONFLICT(slug) DO NOTHING").bind("mafivera","Mafivera","Ein Strategiespiel mit Wirtschaft, Produktion, Handel und Familien.",10));
  statements.push(db.prepare("INSERT INTO projects(slug,name,description,sort_order) VALUES (?,?,?,?) ON CONFLICT(slug) DO NOTHING").bind("vyrion","Vyrion","Ein mittelalterliches Minecraft-Projekt mit Drachen und Spielerwirtschaft.",20));
  statements.push(db.prepare("INSERT INTO settings(key,value) VALUES ('schema_version','1') ON CONFLICT(key) DO NOTHING"));
  await db.batch(statements);
  const check = await db.prepare(countSql).first();
  if (Number(check?.n) !== 8) throw new Error("Schema incomplete");
}
const json = (body,status=200) => Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
export default {
  async scheduled(controller,env,ctx){ctx.waitUntil(collectDownloads(env,controller.scheduledTime));},
  async fetch(request, env) {
    const url = new URL(request.url);
    // Stable branded public entry points. Keep the existing game origin so that
    // Android endpoints, browser sessions and account storage remain unchanged.
    const axtLaunch=url.pathname.match(/^\/axt-und-klaue(?:\/(ios))?\/?$/);
    if(axtLaunch){
      if(request.method!=="GET"&&request.method!=="HEAD")return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
      const location="https://axt-und-klaue.donnergardfollowers.workers.dev/"+(axtLaunch[1]==="ios"?"?install=ios":"");
      // Fixed destination, no user-controlled query or credentials forwarded.
      return new Response(null,{status:302,headers:{Location:location,"Cache-Control":"no-store"}});
    }
    if (url.pathname.startsWith("/media/")) {try{return await mediaRoute(request,env);}catch{return new Response("Bild nicht verfügbar",{status:503,headers:{"Cache-Control":"no-store"}});}}
    if(url.pathname==="/api/installation-statistics-health"&&request.method==="GET"){const d=await installationSummary(env);return json({revision:1,available:d.total!==null,historyReady:d.last24h!==null});}
    if(url.pathname==="/api/download-statistics-health"&&request.method==="GET"){const d=await downloadMetrics(env,"axt-und-klaue");const source=d.sources.find(r=>r.id==="axt-github");return json({revision:3,available:source?.total!=null,stale:source?.stale===true,historyReady:source?.last24h!=null});}
    if (url.pathname === "/api/version" && request.method==="GET") return json({version:"2.9.10",axtModeration:true,developerDownloadMetrics:true,downloadMetricsRevision:3,installationMetricsRevision:1,axtPlayerOverview:true,singleMafiveraLogin:true,embeddedDeveloperTools:true,axtDeveloper:true,directHtmlDelivery:true,gameDownloads:true,mafiveraDeveloper:true,homepage:"expanded",imageUpload:true,serverWebsiteField:false,brandLogo:true,community:true,categoryOnlyNavigation:true,directLinks:true,discordLandingButtons:true,managerApprovals:true,administratorDirectory:true,editorialRedesign:true,pagesReady:true});
    if (url.pathname === "/api/health") {
      if (request.method !== "GET") return new Response(null,{status:405,headers:{Allow:"GET"}});
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        if (result?.ok !== 1) return json({database:"unavailable"},503);
      } catch {
        return json({database:"unavailable"},503);
      }
      try {
        await ensureSchema(env.DB);
        let axtAccounts="unavailable";
        try{await env.AXT_DB.prepare("SELECT 1 FROM accounts LIMIT 1").all();axtAccounts="connected";}catch{}
        return json({database:"connected",schema:"ready",tables:8,axtAccounts});
      } catch (error) {
        console.error("Schema initialization failed",error);
        return json({database:"connected",schema:"unavailable"},503);
      }
    }
    if (url.pathname === "/admin/axt-und-klaue" || url.pathname.startsWith("/admin/axt-und-klaue/")) {try{return await axtAdmin(request,env);}catch(error){console.error("Axt admin",error);return json({error:"Axt-Entwicklerbereich momentan nicht verfügbar"},503);}}
    if (url.pathname === "/api/game-config/axt-und-klaue") {try{return await axtPublicConfig(request,env);}catch{return json({error:"Spielkonfiguration momentan nicht verfügbar"},503);}}
    if (url.pathname === "/api/game-status/axt-und-klaue") {try{return await axtPublicStatus(request,env);}catch{return json({error:"Spielstatus momentan nicht verfügbar"},503);}}
    if (url.pathname === "/admin/mafivera" || url.pathname.startsWith("/admin/mafivera/")) {try{return await mafiveraAdmin(request,env);}catch{return json({error:"Entwicklerbereich nicht verfügbar"},503);}}
    if (/^\/api\/(download|game-version)\/(mafivera|axt-und-klaue)$/.test(url.pathname)) return gameRoute(request);
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
      try { return await adminRoute(request,env,adminHtml); }
      catch { return json({error:"Verwaltung derzeit nicht verfügbar"},503); }
    }
    if (url.pathname === "/api/content") {
      if(request.method!=="GET")return json({error:"Methode nicht erlaubt"},405);
      try { return await publicContent(env); }
      catch { return json({error:"Inhalte derzeit nicht verfügbar"},503); }
    }
    if (url.pathname.startsWith("/api/")) return new Response("Not found",{status:404});
    if(request.method!=="GET"&&request.method!=="HEAD")return new Response("Method not allowed",{status:405});
    if(url.pathname==="/"||/^\/(serverschmiede|interactive|community|partner|ueber-uns|kontakt)(\/[^/]+)*\/?$/.test(url.pathname)){
      // Serve the public HTML directly. A missing or misconfigured ASSETS binding
      // must not take down the website or its project routes.
      return new Response(request.method==="HEAD"?null:publicHtml,{status:200,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    }
    try {
      if(!env.ASSETS?.fetch)return new Response("Datei nicht verfügbar",{status:404});
      return await env.ASSETS.fetch(request);
    } catch(error) {
      console.error("Static asset delivery failed",url.pathname,error);
      return new Response("Datei momentan nicht verfügbar",{status:503,headers:{"Cache-Control":"no-store"}});
    }
  }
};


