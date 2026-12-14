import {prepareImage,localImage,removeUnusedImage} from "./media.js";
import {ensureV2,isOwner,listAccounts,changeAccount} from "./members.js";
import {passwordActor,loginPage,login,logout} from "./password-auth.js";
// Content administration. All SQL identifiers come from this fixed allowlist.
export const definitions = {
  community_groups: {title:"WhatsApp-Gruppen",fields:{name:"text",description:"long",details:"long",invite_url:"whatsapp",image_url:"url",sort_order:"number",visible:"bool"}},
  community_hubs: {title:"WhatsApp-Communities",fields:{name:"text",description:"long",details:"long",invite_url:"whatsapp",image_url:"url",sort_order:"number",visible:"bool"}},
  community_other: {title:"Weitere Community-Angebote",fields:{name:"text",description:"long",details:"long",invite_url:"url",image_url:"url",sort_order:"number",visible:"bool"}},
  team: {title:"Teammitglieder",fields:{name:"text",role_id:"role",description:"long",image_url:"url",project:"text",sort_order:"number",visible:"bool"}},
  roles: {title:"Positionen",fields:{name:"text",sort_order:"number",active:"bool"}},
  servers: {title:"Server / Discord-Server",fields:{category:"category",server_type:"server_type",project_slug:"project_ref",name:"text",discord_url:"discord",game:"text",description:"long",details:"long",address:"host",port:"port",image_url:"url",status:"text",sort_order:"number",visible:"bool"}},
  projects: {title:"Projekte",fields:{category:"category",slug:"slug",discord_url:"discord",name:"text",description:"long",details:"long",status:"text",url:"url",image_url:"url",sort_order:"number",visible:"bool"}},
  service_prices: {title:"Dienstleistungen / Preisliste",fields:{name:"text",description:"long",price:"text",sort_order:"number",visible:"bool"}},
  partners: {title:"Partner",fields:{name:"text",description:"long",url:"url",image_url:"url",sort_order:"number",visible:"bool"}},
  news: {title:"Neuigkeiten",fields:{title:"text",body:"long",image_url:"url",published_at:"date",visible:"bool"}}
};
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
const order=(t)=>t==="news"?"published_at DESC,id DESC":"sort_order,id";
export async function publicContent(env){
  await ensureV2(env.DB);
  const queries={
    community_groups:"SELECT id,name,description,details,invite_url,image_url FROM community_groups WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    community_hubs:"SELECT id,name,description,details,invite_url,image_url FROM community_hubs WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    community_other:"SELECT id,name,description,details,invite_url,image_url FROM community_other WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    team:"SELECT t.id,t.name,t.description,t.image_url,t.project,r.name AS role FROM team t LEFT JOIN roles r ON r.id=t.role_id WHERE t.visible=1 ORDER BY t.sort_order,t.id LIMIT 500",
    servers:"SELECT id,category,server_type,project_slug,CASE WHEN server_type='discord' THEN discord_url ELSE '' END AS discord_url,name,game,description,details,CASE WHEN server_type='discord' THEN '' ELSE address END AS address,CASE WHEN server_type='discord' THEN NULL ELSE port END AS port,url,image_url,status FROM servers WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    projects:"SELECT id,category,discord_url,slug,name,description,details,status,url,image_url FROM projects WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    service_prices:"SELECT id,name,description,price FROM service_prices WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    partners:"SELECT id,name,description,url,image_url FROM partners WHERE visible=1 ORDER BY sort_order,id LIMIT 500",
    news:"SELECT id,title,body,image_url,published_at FROM news WHERE visible=1 AND (published_at IS NULL OR datetime(published_at)<=CURRENT_TIMESTAMP) ORDER BY published_at DESC,id DESC LIMIT 100"
  };
  const names=Object.keys(queries);
  const rows=await env.DB.batch(names.map(n=>env.DB.prepare(queries[n])));
  return json(Object.fromEntries(names.map((n,i)=>[n,rows[i].results])),200,{"Access-Control-Allow-Origin":"*"});
}
function normalize(value,type,key){
  if(type==="server_type"){if(!["discord","minecraft","gameserver"].includes(value))throw Error("Servertyp auswählen.");return value;}
  if(type==="port"){if(value===null||value==="")return null;if(!Number.isSafeInteger(value)||value<1||value>65535)throw Error("Port muss zwischen 1 und 65535 liegen.");return value;}
  if(type==="project_ref"){if(typeof value!=="string"||(value&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)))throw Error("Projekt auswählen.");return value;}
  if(type==="host"){if(typeof value!=="string"||value.length>200||/[\s\/\\?#@]/.test(value.trim()))throw Error("Server-IP oder Hostname ohne URL eingeben.");return value.trim();}
  if(type==="category"){if(!["serverschmiede","interactive"].includes(value))throw Error("Kategorie auswählen.");return value;}
  if(type==="bool"){if(value===true||value===1)return 1;if(value===false||value===0)return 0;throw Error("Ungültige Auswahl: "+key);}
  if(type==="role"&&(value===null||value===""))return null;
  if(type==="number"||type==="role"){if(!Number.isSafeInteger(value)||value<0||value>2147483647||(type==="role"&&value===0))throw Error("Ungültige Zahl: "+key);return value;}
  if(type==="date"&&(value===null||value===""))return null;
  if(typeof value!=="string")throw Error("Ungültiges Feld: "+key);
  value=value.trim();if(value.length>(type==="long"?12000:(type==="url"||type==="discord"||type==="whatsapp")?2048:200))throw Error("Zu lang: "+key);
  if((key==="name"||key==="title"||key==="slug")&&!value)throw Error("Pflichtfeld: "+key);
  if(type==="slug"&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))throw Error("Slug nur Kleinbuchstaben, Zahlen und Bindestriche.");
  if((type==="url"||type==="discord")&&value){let u;try{u=new URL(value);}catch{throw Error("Ungültige URL: "+key);}if(u.protocol!=="https:"||u.username||u.password)throw Error("Nur HTTPS-Links erlaubt.");if(type==="discord"&&!((u.hostname==="discord.gg"&&/^\/[A-Za-z0-9-]+\/?$/.test(u.pathname))||(["discord.com","www.discord.com"].includes(u.hostname)&&/^\/invite\/[A-Za-z0-9-]+\/?$/.test(u.pathname))))throw Error("Bitte einen Discord-Einladungslink eingeben.");}
  if(type==="whatsapp"&&value&&!/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+\/?(?:\?[^#\s]*)?$/.test(value))throw Error("Bitte einen WhatsApp-Einladungslink (chat.whatsapp.com) eingeben.");
  if(type==="date"&&value){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)||!Number.isFinite(Date.parse(value+"Z")))throw Error("Ungültiges Datum.");value=value.replace("T"," ");}
  return value;
}
export async function adminRoute(request,env,html){
  const url=new URL(request.url);
  if(url.pathname==="/admin/login")return login(request,env);
  if(url.pathname==="/admin/logout")return logout(request,env);
  const actor=await passwordActor(request,env);
  if(!actor){
    if((url.pathname==="/admin"||url.pathname==="/admin/")&&request.method==="GET")return loginPage(env);
    return json({error:"Administratoranmeldung erforderlich."},401);
  }
  if(url.pathname==="/admin"||url.pathname==="/admin/"){
    if(request.method!=="GET")return json({error:"Methode nicht erlaubt"},405);
    return new Response(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https: blob: data:; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
  }
  await ensureV2(env.DB);
  const owner=isOwner(actor,env);
  const allowed={...definitions};
  if(url.pathname!=="/admin/api")return json({error:"Nicht gefunden"},404);
  if(request.method==="GET"){
    const rows=await env.DB.batch(Object.keys(allowed).map(t=>env.DB.prepare("SELECT * FROM "+t+" ORDER BY "+order(t)+" LIMIT 1000")));
    const data=Object.fromEntries(Object.keys(allowed).map((t,i)=>[t,rows[i].results]));
    const accounts=await listAccounts(env.DB);
    if(owner){allowed.member_admins={title:"Manager-Zugänge",fields:{name:"text",email:"email",password:"password",position:"manager_position",active:"bool"}};data.member_admins=accounts;}
    const administrators=administratorDirectory(accounts,actor,env,owner);
    const approvals=await approvalList(env.DB,actor,owner);
    return json({definitions:allowed,data,owner,approvals,administrators});
  }
  if(request.method!=="POST")return json({error:"Methode nicht erlaubt"},405);
  if(request.headers.get("Origin")!==url.origin||request.headers.get("X-DF-Admin")!=="1"||!request.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"Unzulässige Anfrage"},403);
  let body;try{const max=520000;if(Number(request.headers.get("Content-Length"))>max)return json({error:"Anfrage zu groß"},413);const reader=request.body.getReader(),decoder=new TextDecoder();let raw="",size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return json({error:"Anfrage zu groß"},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();body=JSON.parse(raw);}catch{return json({error:"Ungültige Anfrage"},400);}
  if(body?.table==="member_admins"){try{const result=await changeAccount(env,actor,body);return json(result,result.status||200);}catch{return json({error:"Konto konnte nicht gespeichert werden. E-Mail eventuell bereits vergeben."},400);}}
  try{
    if(body?.action==="review"||body?.action==="approve"||body?.action==="reject")return await reviewAction(env,actor,owner,body);
    if(!body||!Object.hasOwn(allowed,body.table)||!["save","delete"].includes(body.action))return json({error:"Ungültige Aktion"},400);
    const plan=await planChange(env.DB,body);
    if(!owner){
      await env.DB.prepare("INSERT INTO content_approvals(actor,entity,target_id,action,label,payload,before_json,after_json,image_data) VALUES (?,?,?,?,?,?,?,?,?)").bind(actor,plan.table,plan.id,plan.action,plan.label,JSON.stringify(plan.payload),JSON.stringify(plan.before),JSON.stringify(plan.after),plan.imageData).run();
      return json({ok:true,pending:true});
    }
    await applyChange(env.DB,plan,actor);
    return json({ok:true});
  }catch(e){if(e.message?.startsWith("D1_")||e.message?.includes("SQLITE"))return json({error:"Datenbankfehler: Eintrag prüfen, möglicherweise bereits vorhanden."},400);return json({error:e.message||"Speichern fehlgeschlagen"},400);}
}
function administratorDirectory(accounts,actor,env,owner){
 const master={name:"Donnerfaust",position:"master",active:1,self:owner};
 if(owner)master.email=(env.ADMIN_EMAIL||"donnerfaustsserverschmiede@gmail.com").trim().toLowerCase();
 return [master,...accounts.filter(a=>owner||a.active).map(a=>({name:a.name,position:"manager",active:a.active,self:a.email===actor,...(owner?{id:a.id,email:a.email}:a.email===actor?{email:a.email}:{})}))];
}
async function approvalList(db,actor,owner){
 const columns="id,actor,entity,target_id,action,label,status,created_at,reviewed_at";
 const query=owner?db.prepare("SELECT "+columns+" FROM content_approvals ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,id DESC LIMIT 200"):db.prepare("SELECT "+columns+" FROM content_approvals WHERE actor=? ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,id DESC LIMIT 200").bind(actor);
 return (await query.all()).results;
}
async function planChange(db,body,guard=null){
 const table=body.table,id=body.id??null;
 if(!Object.hasOwn(definitions,table)||!["save","delete"].includes(body.action)||id!==null&&(!Number.isSafeInteger(id)||id<=0))throw Error("Ungültiger Eintrag.");
 const fields=definitions[table].fields,names=Object.keys(fields);
 const before=id===null?null:await db.prepare("SELECT * FROM "+table+" WHERE id=?").bind(id).first();
 if(id!==null&&!before)throw Error("Eintrag nicht gefunden.");
 const payload={table,id,action:body.action};
 let action,values=[],after=null,upload=null,imageData="";
 const oldImage=before?.image_url;
 if(body.action==="delete"){if(id===null)throw Error("ID fehlt.");action="delete";}
 else{
  if(!body.values||typeof body.values!=="object")throw Error("Felder fehlen.");
  const input=Object.fromEntries(names.map(n=>[n,body.values[n]]));
  payload.values={...input};
  if(table==="servers"){
   const type=normalize(input.server_type,"server_type","server_type");
   if(type==="discord"){input.game="Discord";input.address="";input.port=null;}
   else{input.discord_url="";if(type==="minecraft")input.game="Minecraft";}
   if(input.project_slug){const project=await db.prepare("SELECT slug FROM projects WHERE slug=? AND category=?").bind(input.project_slug,input.category).first();if(!project)throw Error("Das gewählte Projekt gehört nicht zur ausgewählten Kategorie.");}
   if(input.visible&&(type==="discord"?!input.discord_url:!input.address))throw Error(type==="discord"?"Für einen öffentlichen Discord-Server bitte einen Einladungslink eintragen.":"Für einen öffentlichen Gameserver bitte die Server-IP oder den Hostnamen eintragen.");
  }
  if(Object.hasOwn(fields,"image_url")&&body.image_data){imageData=body.image_data;upload=await prepareImage(db,imageData,guard);input.image_url=upload.path;}
  if(Object.hasOwn(fields,"image_url")&&localImage(input.image_url)&&!upload&&input.image_url!==oldImage)throw Error("Bitte Bild vom Gerät auswählen.");
  values=names.map(n=>n==="image_url"&&localImage(input[n])?input[n]:normalize(input[n],fields[n],n));
  after=Object.fromEntries(names.map((n,i)=>[n,values[i]]));if(upload)after.image_url="Neuer Bild-Upload";
  action=id===null?"create":"update";
 }
 const label=String(after?.name||after?.title||before?.name||before?.title||definitions[table].title).slice(0,200);
 return {table,id,action,names,values,before,after,upload,imageData,payload,label,oldImage};
}
function mutation(db,p,guard=null){
 const {table,id,action,names,values}=p;
 const suffix=guard?" AND "+guard.sql:"",args=guard?guard.args:[];
 if(action==="delete")return db.prepare("DELETE FROM "+table+" WHERE id=?"+suffix).bind(id,...args);
 if(action==="create")return db.prepare("INSERT INTO "+table+" ("+names.join(",")+") "+(guard?"SELECT "+names.map(()=>"?").join(",")+" WHERE "+guard.sql:"VALUES ("+names.map(()=>"?").join(",")+")")).bind(...values,...args);
 return db.prepare("UPDATE "+table+" SET "+names.map(n=>n+"=?").join(",")+(table==="roles"?"":",updated_at=CURRENT_TIMESTAMP")+" WHERE id=?"+suffix).bind(...values,id,...args);
}
async function cleanupImage(db,p){if(p.oldImage&&(p.action==="delete"||p.upload||p.after?.image_url!==p.oldImage)){try{await removeUnusedImage(db,p.oldImage);}catch{}}}
async function applyChange(db,p,actor){
 const result=await db.batch([...(p.upload?[p.upload.statement]:[]),mutation(db,p),db.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,?,?,?)").bind(actor,p.action,p.table,p.id===null?null:String(p.id))]);
 if(!result[p.upload?1:0].meta?.changes)throw Error("Eintrag nicht gefunden oder unverändert.");
 await cleanupImage(db,p);
}
async function reviewAction(env,actor,owner,body){
 const db=env.DB,id=body.approval_id;
 if(!Number.isSafeInteger(id)||id<=0)return json({error:"Ungültige Freigabe."},400);
 const row=await db.prepare("SELECT * FROM content_approvals WHERE id=?").bind(id).first();
 if(!row||!owner&&row.actor!==actor)return json({error:"Freigabe nicht gefunden."},404);
 if(body.action==="review")return json({id:row.id,status:row.status,before:JSON.parse(row.before_json),after:JSON.parse(row.after_json),image_data:row.image_data,entity:row.entity,label:row.label,action:row.action,actor:row.actor,created_at:row.created_at});
 if(!owner)return json({error:"Nur der Master darf Änderungen freigeben."},403);
 if(row.status!=="pending")return json({error:"Dieser Antrag wurde bereits bearbeitet."},409);
 if(body.action==="reject"){
  const r=await db.prepare("UPDATE content_approvals SET status='rejected',reviewer=?,reviewed_at=CURRENT_TIMESTAMP,image_data='' WHERE id=? AND status='pending'").bind(actor,id).run();
  return r.meta?.changes?json({ok:true}):json({error:"Antrag bereits bearbeitet."},409);
 }
 const payload=JSON.parse(row.payload);
 const token=crypto.randomUUID(),guard={sql:"EXISTS(SELECT 1 FROM content_approvals WHERE id=? AND status='applying' AND claim=?)",args:[id,token]};
 const p=await planChange(db,{...payload,image_data:row.image_data},guard);
 const original=JSON.parse(row.before_json);
 if(JSON.stringify(p.before)!==JSON.stringify(original))return json({error:"Der öffentliche Eintrag wurde inzwischen geändert. Bitte diesen Antrag ablehnen und neu einreichen lassen."},409);
 // Atomically claim and compare every original column, then apply only under our claim.
 const keys=original?Object.keys(original):[];
 if(keys.some(k=>!/^[a-z_]+$/.test(k)))throw Error("Ungültiger Datenstand.");
 const snapshot=original?" AND EXISTS(SELECT 1 FROM "+p.table+" WHERE "+keys.map(k=>k+" IS ?").join(" AND ")+")":"";
 const claim=db.prepare("UPDATE content_approvals SET status='applying',claim=? WHERE id=? AND status='pending'"+snapshot).bind(token,id,...keys.map(k=>original[k]));
 const audit=db.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) SELECT ?,?,?,? WHERE "+guard.sql).bind(actor,"approve:"+p.action,p.table,p.id===null?null:String(p.id),...guard.args);
 const finish=db.prepare("UPDATE content_approvals SET status='approved',reviewer=?,reviewed_at=CURRENT_TIMESTAMP,image_data='',claim='' WHERE id=? AND status='applying' AND claim=?").bind(actor,id,token);
 const result=await db.batch([claim,...(p.upload?[p.upload.statement]:[]),mutation(db,p,guard),audit,finish]);
 if(!result[0].meta?.changes)return json({error:"Antrag oder Eintrag wurde inzwischen geändert."},409);
 await cleanupImage(db,p);return json({ok:true});
}
