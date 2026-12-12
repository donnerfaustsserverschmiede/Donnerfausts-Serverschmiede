// Content administration. All SQL identifiers come from this fixed allowlist.
export const definitions = {
  team: {title:"Teammitglieder",fields:{name:"text",role_id:"role",description:"long",image_url:"url",project:"text",sort_order:"number",visible:"bool"}},
  roles: {title:"Positionen",fields:{name:"text",sort_order:"number",active:"bool"}},
  servers: {title:"Server",fields:{name:"text",game:"text",description:"long",address:"text",url:"url",image_url:"url",status:"text",sort_order:"number",visible:"bool"}},
  projects: {title:"Projekte",fields:{slug:"slug",name:"text",description:"long",status:"text",url:"url",image_url:"url",sort_order:"number",visible:"bool"}},
  partners: {title:"Partner",fields:{name:"text",description:"long",url:"url",image_url:"url",sort_order:"number",visible:"bool"}},
  news: {title:"Neuigkeiten",fields:{title:"text",body:"long",image_url:"url",published_at:"date",visible:"bool"}}
};
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
const decode=(s)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
let keysCache;
async function authenticate(request,env){
  const domain=(env.ACCESS_TEAM_DOMAIN||"").replace(/\/$/,"");
  const aud=env.ACCESS_AUD, admin=(env.ADMIN_EMAIL||"").trim().toLowerCase();
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain)||!aud||!admin)return null;
  try{
    const token=request.headers.get("Cf-Access-Jwt-Assertion")||"";
    if(token.length>16000)return null;
    const parts=token.split("."); if(parts.length!==3)return null;
    const [head,payload,sig]=parts;
    const h=JSON.parse(new TextDecoder().decode(decode(head))),p=JSON.parse(new TextDecoder().decode(decode(payload)));
    if(h.alg!=="RS256"||typeof h.kid!=="string"||p.iss!==domain||!Array.isArray(p.aud)||!p.aud.includes(aud)||typeof p.exp!=="number"||p.exp<=Date.now()/1000||(p.nbf!==undefined&&p.nbf>Date.now()/1000)||typeof p.email!=="string"||p.email.toLowerCase()!==admin)return null;
    if(!keysCache||keysCache.domain!==domain||keysCache.until<Date.now()||!keysCache.keys.some(k=>k.kid===h.kid)){
      const res=await fetch(domain+"/cdn-cgi/access/certs");if(!res.ok)return null;
      const data=await res.json(); if(!Array.isArray(data.keys))return null;
      keysCache={domain,keys:data.keys,until:Date.now()+300000};
    }
    const jwk=keysCache.keys.find(k=>k.kid===h.kid&&k.kty==="RSA");if(!jwk)return null;
    const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
    const ok=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(sig),new TextEncoder().encode(head+"."+payload));
    return ok?admin:null;
  }catch{return null;}
}
const order=(t)=>t==="news"?"published_at DESC,id DESC":"sort_order,id";
export async function publicContent(env){
  const queries={
    team:"SELECT t.id,t.name,t.description,t.image_url,t.project,r.name AS role FROM team t LEFT JOIN roles r ON r.id=t.role_id WHERE t.visible=1 ORDER BY t.sort_order,t.id LIMIT 500",
    servers:"SELECT id,name,game,description,address,url,image_url,status FROM servers WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    projects:"SELECT id,slug,name,description,status,url,image_url FROM projects WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    partners:"SELECT id,name,description,url,image_url FROM partners WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    news:"SELECT id,title,body,image_url,published_at FROM news WHERE visible=1 AND (published_at IS NULL OR datetime(published_at)<=CURRENT_TIMESTAMP) ORDER BY published_at DESC,id DESC LIMIT 100"
  };
  const names=Object.keys(queries);
  const rows=await env.DB.batch(names.map(n=>env.DB.prepare(queries[n])));
  return json(Object.fromEntries(names.map((n,i)=>[n,rows[i].results])),200,{"Access-Control-Allow-Origin":"*"});
}
function normalize(value,type,key){
  if(type==="bool"){if(value===true||value===1)return 1;if(value===false||value===0)return 0;throw Error("Ungültige Auswahl: "+key);}
  if(type==="role"&&(value===null||value===""))return null;
  if(type==="number"||type==="role"){if(!Number.isSafeInteger(value)||value<0||value>2147483647||(type==="role"&&value===0))throw Error("Ungültige Zahl: "+key);return value;}
  if(type==="date"&&(value===null||value===""))return null;
  if(typeof value!=="string")throw Error("Ungültiges Feld: "+key);
  value=value.trim();if(value.length>(type==="long"?12000:type==="url"?2048:200))throw Error("Zu lang: "+key);
  if((key==="name"||key==="title"||key==="slug")&&!value)throw Error("Pflichtfeld: "+key);
  if(type==="slug"&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))throw Error("Slug nur Kleinbuchstaben, Zahlen und Bindestriche.");
  if(type==="url"&&value){let u;try{u=new URL(value);}catch{throw Error("Ungültige URL: "+key);}if(u.protocol!=="https:"||u.username||u.password)throw Error("Nur HTTPS-Links erlaubt.");}
  if(type==="date"&&value){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)||!Number.isFinite(Date.parse(value+"Z")))throw Error("Ungültiges Datum.");value=value.replace("T"," ");}
  return value;
}
export async function adminRoute(request,env,html){
  const url=new URL(request.url);
  const actor=await authenticate(request,env);
  if(!actor)return json({error:"Administratoranmeldung erforderlich. Cloudflare Access muss eingerichtet sein."},403);
  if(url.pathname==="/admin"||url.pathname==="/admin/"){
    if(request.method!=="GET")return json({error:"Methode nicht erlaubt"},405);
    return new Response(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
  }
  if(url.pathname!=="/admin/api")return json({error:"Nicht gefunden"},404);
  if(request.method==="GET"){
    const rows=await env.DB.batch(Object.keys(definitions).map(t=>env.DB.prepare("SELECT * FROM "+t+" ORDER BY "+order(t)+" LIMIT 1000")));
    return json({definitions,data:Object.fromEntries(Object.keys(definitions).map((t,i)=>[t,rows[i].results]))});
  }
  if(request.method!=="POST")return json({error:"Methode nicht erlaubt"},405);
  if(request.headers.get("Origin")!==url.origin||request.headers.get("X-DF-Admin")!=="1"||!request.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"Unzulässige Anfrage"},403);
  let body;try{const raw=await request.text();if(raw.length>32000)return json({error:"Anfrage zu groß"},413);body=JSON.parse(raw);}catch{return json({error:"Ungültige Anfrage"},400);}
  if(!body||!Object.hasOwn(definitions,body.table)||!["save","delete"].includes(body.action))return json({error:"Ungültige Aktion"},400);
  const table=body.table,id=body.id??null;
  if(id!==null&&(!Number.isSafeInteger(id)||id<=0))return json({error:"Ungültige ID"},400);
  try{
    let statement,action;
    if(body.action==="delete"){
      if(id===null)return json({error:"ID fehlt"},400);
      statement=env.DB.prepare("DELETE FROM "+table+" WHERE id=?").bind(id);action="delete";
    }else{
      const fields=definitions[table].fields, names=Object.keys(fields);
      if(!body.values||typeof body.values!=="object")throw Error("Felder fehlen.");
      const values=names.map(n=>normalize(body.values[n],fields[n],n));
      if(id===null){statement=env.DB.prepare("INSERT INTO "+table+" ("+names.join(",")+") VALUES ("+names.map(()=>"?").join(",")+")").bind(...values);action="create";}
      else {statement=env.DB.prepare("UPDATE "+table+" SET "+names.map(n=>n+"=?").join(",")+(table==="roles"?"":",updated_at=CURRENT_TIMESTAMP")+" WHERE id=?").bind(...values,id);action="update";}
    }
    const result=await env.DB.batch([statement,env.DB.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,?,?,?)").bind(actor,action,table,id===null?null:String(id))]);
    if(!result[0].meta?.changes)return json({error:"Eintrag nicht gefunden oder unverändert"},404);
    return json({ok:true});
  }catch(e){if(e.message?.startsWith("D1_")||e.message?.includes("SQLITE"))return json({error:"Datenbankfehler: Eintrag prüfen, möglicherweise bereits vorhanden."},400);return json({error:e.message||"Speichern fehlgeschlagen"},400);}
}
