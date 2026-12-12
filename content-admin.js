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
    return new Response(html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src https: blob: data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
  }
  await ensureV2(env.DB);
  const owner=isOwner(actor,env);
  const allowed=Object.fromEntries(Object.entries(definitions).filter(([t])=>owner||!["team","roles"].includes(t)));
  if(url.pathname!=="/admin/api")return json({error:"Nicht gefunden"},404);
  if(request.method==="GET"){
    const rows=await env.DB.batch(Object.keys(allowed).map(t=>env.DB.prepare("SELECT * FROM "+t+" ORDER BY "+order(t)+" LIMIT 1000")));
    const data=Object.fromEntries(Object.keys(allowed).map((t,i)=>[t,rows[i].results]));if(owner){allowed.member_admins={title:"Admin-Zugänge",fields:{team_id:"team",email:"email",active:"bool",reset_password:"bool"}};data.member_admins=await listAccounts(env.DB);}return json({definitions:allowed,data,owner});
  }
  if(request.method!=="POST")return json({error:"Methode nicht erlaubt"},405);
  if(request.headers.get("Origin")!==url.origin||request.headers.get("X-DF-Admin")!=="1"||!request.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"Unzulässige Anfrage"},403);
  let body;try{const max=520000;if(Number(request.headers.get("Content-Length"))>max)return json({error:"Anfrage zu groß"},413);const reader=request.body.getReader(),decoder=new TextDecoder();let raw="",size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return json({error:"Anfrage zu groß"},413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();body=JSON.parse(raw);}catch{return json({error:"Ungültige Anfrage"},400);}
  if(body?.table==="member_admins"){try{const result=await changeAccount(env,actor,body);return json(result,result.status||200);}catch{return json({error:"Konto konnte nicht gespeichert werden. E-Mail oder Teammitglied eventuell bereits vergeben."},400);}}
  if(!body||!Object.hasOwn(allowed,body.table)||!["save","delete"].includes(body.action))return json({error:"Ungültige Aktion"},400);
  const table=body.table,id=body.id??null;
  if(id!==null&&(!Number.isSafeInteger(id)||id<=0))return json({error:"Ungültige ID"},400);
  try{
    let statement,action,upload=null;
    const hasImage=Object.hasOwn(definitions[table].fields,"image_url");
    const oldImage=hasImage&&id!==null?await env.DB.prepare("SELECT image_url FROM "+table+" WHERE id=?").bind(id).first():null;
    if(id!==null&&hasImage&&!oldImage)return json({error:"Eintrag nicht gefunden"},404);
    if(body.action==="delete"){
      if(id===null)return json({error:"ID fehlt"},400);
      statement=env.DB.prepare("DELETE FROM "+table+" WHERE id=?").bind(id);action="delete";
    }else{
      const fields=definitions[table].fields, names=Object.keys(fields);
      if(!body.values||typeof body.values!=="object")throw Error("Felder fehlen.");
      const input={...body.values};
      if(table==="servers"){
        const type=normalize(input.server_type,"server_type","server_type");
        if(type==="discord"){input.game="Discord";input.address="";input.port=null;}
        else{input.discord_url="";if(type==="minecraft")input.game="Minecraft";}
        if(input.project_slug){const project=await env.DB.prepare("SELECT slug FROM projects WHERE slug=? AND category=?").bind(input.project_slug,input.category).first();if(!project)throw Error("Das gewählte Projekt gehört nicht zur ausgewählten Kategorie.");}
        if(input.visible&&(type==="discord"?!input.discord_url:!input.address))throw Error(type==="discord"?"Für einen öffentlichen Discord-Server bitte einen Einladungslink eintragen.":"Für einen öffentlichen Gameserver bitte die Server-IP oder den Hostnamen eintragen.");
      }
      if(hasImage&&body.image_data){upload=await prepareImage(env.DB,body.image_data);input.image_url=upload.path;}
      if(hasImage&&localImage(input.image_url)&&!upload&&input.image_url!==oldImage?.image_url)throw Error("Bitte Bild vom Gerät auswählen.");
      const values=names.map(n=>n==="image_url"&&localImage(input[n])?input[n]:normalize(input[n],fields[n],n));
      if(id===null){statement=env.DB.prepare("INSERT INTO "+table+" ("+names.join(",")+") VALUES ("+names.map(()=>"?").join(",")+")").bind(...values);action="create";}
      else {statement=env.DB.prepare("UPDATE "+table+" SET "+names.map(n=>n+"=?").join(",")+(table==="roles"?"":",updated_at=CURRENT_TIMESTAMP")+" WHERE id=?").bind(...values,id);action="update";}
    }
    const result=await env.DB.batch([...(upload?[upload.statement]:[]),statement,env.DB.prepare("INSERT INTO audit_log(actor,action,entity,entity_id) VALUES (?,?,?,?)").bind(actor,action,table,id===null?null:String(id))]);
    if(!result[upload?1:0].meta?.changes)return json({error:"Eintrag nicht gefunden oder unverändert"},404);
    if(oldImage?.image_url&&(body.action==="delete"||upload||body.values?.image_url!==oldImage.image_url)){try{await removeUnusedImage(env.DB,oldImage.image_url);}catch{}}
    return json({ok:true});
  }catch(e){if(e.message?.startsWith("D1_")||e.message?.includes("SQLITE"))return json({error:"Datenbankfehler: Eintrag prüfen, möglicherweise bereits vorhanden."},400);return json({error:e.message||"Speichern fehlgeschlagen"},400);}
}
