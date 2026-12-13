import {passwordActor} from "./password-auth.js";
import {isOwner,ensureV2} from "./members.js";
const MAX=320*1024;
const tables=["team","servers","projects","partners","news","community_groups","community_hubs","community_other"];
const pathPattern=/^\/media\/[a-f0-9-]{36}$/;
const notFound=()=>new Response("Bild nicht gefunden",{status:404,headers:{"Cache-Control":"no-store"}});
let ready;
async function ensureMedia(db){
 if(!ready)ready=db.prepare("CREATE TABLE IF NOT EXISTS media_images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, content TEXT NOT NULL)").run().catch(e=>{ready=null;throw e;});
 await ready;
}
export function localImage(path){return typeof path==="string"&&pathPattern.test(path);}
export async function prepareImage(db,data,guard=null){
 if(typeof data!=="string"||data.length>Math.ceil(MAX/3)*4+40)throw Error("Bild ist zu groß.");
 const match=/^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
 if(!match)throw Error("Nur JPG, PNG und WebP werden unterstützt.");
 const [,mime,content]=match;
 let bytes;try{bytes=atob(content);}catch{throw Error("Ungültige Bilddatei.");}
 if(bytes.length>MAX||bytes.length<12)throw Error("Ungültige Bildgröße.");
 const valid=mime==="image/webp"?bytes.slice(0,4)==="RIFF"&&bytes.slice(8,12)==="WEBP":mime==="image/png"?bytes.slice(0,8)==="\x89PNG\r\n\x1a\n":bytes.charCodeAt(0)===255&&bytes.charCodeAt(1)===216&&bytes.charCodeAt(2)===255;
 if(!valid)throw Error("Ungültiges Bildformat.");
 await ensureMedia(db);
 const id=crypto.randomUUID();
 return {path:"/media/"+id,statement:guard?db.prepare("INSERT INTO media_images(id,mime,content) SELECT ?,?,? WHERE "+guard.sql).bind(id,mime,content,...guard.args):db.prepare("INSERT INTO media_images(id,mime,content) VALUES (?,?,?)").bind(id,mime,content)};
}
function refs(tables,publicOnly){return tables.map(t=>"EXISTS(SELECT 1 FROM "+t+" WHERE image_url=?"+(publicOnly?" AND visible=1"+(t==="news"?" AND (published_at IS NULL OR datetime(published_at)<=CURRENT_TIMESTAMP)":""):"")+")").join(" OR ");}
export async function mediaRoute(request,env){
 const path=new URL(request.url).pathname;
 if(!localImage(path)||!["GET","HEAD"].includes(request.method))return notFound();
 await ensureV2(env.DB);
 await ensureMedia(env.DB);
 const db=env.DB;
 const visible=await db.prepare("SELECT ("+refs(tables,true)+") AS ok").bind(...tables.map(()=>path)).first();
 if(!visible?.ok){
  const actor=await passwordActor(request,env);if(!actor)return notFound();
  const allowed=tables;
  const permitted=await db.prepare("SELECT ("+refs(allowed,false)+") AS ok").bind(...allowed.map(()=>path)).first();
  if(!permitted?.ok)return notFound();
 }
 const row=await db.prepare("SELECT mime,content FROM media_images WHERE id=?").bind(path.slice(7)).first();
 if(!row||!["image/png","image/jpeg","image/webp"].includes(row.mime))return notFound();
 const bytes=Uint8Array.from(atob(row.content),c=>c.charCodeAt(0));
 return new Response(request.method==="HEAD"?null:bytes,{headers:{"Content-Type":row.mime,"Content-Length":String(bytes.length),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Referrer-Policy":"no-referrer"}});
}
export async function removeUnusedImage(db,path){
 if(!localImage(path))return;
 await ensureMedia(db);
 await db.prepare("DELETE FROM media_images WHERE id=? AND NOT ("+refs(tables,false)+")").bind(path.slice(7),...tables.map(()=>path)).run();
}
