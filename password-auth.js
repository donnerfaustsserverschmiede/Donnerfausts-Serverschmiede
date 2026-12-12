import {ensureV2,memberLogin,memberActor} from "./members.js";
// Password is supplied exclusively by a Cloudflare Worker secret.
const EMAIL="donnerfaustsserverschmiede@gmail.com";
const COOKIE="__Host-df_session";
const TTL=8*3600;
const encoder=new TextEncoder();
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"};
const json=(body,status=200,extra={})=>Response.json(body,{status,headers:{...headers,...extra}});
const adminEmail=env=>(env.ADMIN_EMAIL||EMAIL).trim().toLowerCase();
const configured=env=>typeof env.ADMIN_PASSWORD==="string"&&env.ADMIN_PASSWORD.length>=12&&env.ADMIN_PASSWORD.length<=1024;
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
async function digest(s){return new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(s)));}
async function equal(a,b){const x=await digest(a),y=await digest(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;}
async function sessionHash(token,env){const k=await crypto.subtle.importKey("raw",encoder.encode(env.ADMIN_PASSWORD),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(await crypto.subtle.sign("HMAC",k,encoder.encode("df-session-v1:"+token)));}
function tokenFrom(request){const value=(request.headers.get("Cookie")||"").split(";").map(s=>s.trim()).find(s=>s.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);return /^[a-f0-9]{64}$/.test(value||"")?value:null;}
function cookie(value,age){return COOKIE+"="+value+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Strict";}
function sameOrigin(request){return request.headers.get("Origin")===new URL(request.url).origin&&request.headers.get("X-DF-Admin")==="1";}
async function ensure(db){await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS admin_login_limit (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL)")
]);}
export async function passwordActor(request,env){
 if(!configured(env))return null;
 const token=tokenFrom(request);if(!token)return null;
 try{const row=await env.DB.prepare("SELECT expires_at FROM admin_sessions WHERE token_hash=? AND expires_at>?").bind(await sessionHash(token,env),Math.floor(Date.now()/1000)).first();if(row)return adminEmail(env);await ensureV2(env.DB);return await memberActor(env.DB,await sessionHash(token,env),Math.floor(Date.now()/1000));}catch{return null;}
}
const loginHtml=String.raw`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Anmeldung | Donnerfaust Interactive</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(ellipse at top,#172b48,#081223 65%);color:#eaf0fa;font:16px/1.5 system-ui,sans-serif;padding:20px}main{width:min(440px,100%);background:#101d31;border:1px solid #6b5733;border-radius:20px;padding:32px;box-shadow:0 20px 70px #0005}h1{font-size:1.75rem;color:#e5c27a;margin:16px 0 6px}small,a,label{color:#e5c27a}small{letter-spacing:.15em;font-weight:700}p{color:#abb9cc}label{display:block;margin:18px 0 5px}input,button{width:100%;font:inherit;border:1px solid #43536b;border-radius:9px;padding:12px;background:#081223;color:#fff}button{margin-top:22px;background:#e5c27a;color:#081223;font-weight:750;cursor:pointer}button:disabled{opacity:.6}#msg{color:#ffb1b1;min-height:24px}a{font-size:.9rem}.password-wrap{position:relative}.password-wrap input{padding-right:52px}.password-toggle{position:absolute;right:2px;top:50%;transform:translateY(-50%);margin:0;width:44px;height:44px;display:grid;place-items:center;padding:8px;background:transparent;color:#e5c27a;border:0;border-radius:7px}.password-toggle svg{width:24px;height:24px}.password-toggle:focus-visible{outline:2px solid #e5c27a;outline-offset:-3px}</style></head><body><main><small>DONNERFAUST INTERACTIVE</small><h1>Administration</h1><p>Geschützter Zugang zur Website-Verwaltung.</p><form id="login"><label for="email">E-Mail-Adresse</label><input id="email" type="email" autocomplete="username" required maxlength="254"><label for="password">Passwort</label><div class="password-wrap"><input id="password" type="password" autocomplete="current-password" required maxlength="1024"><button type="button" id="toggle-password" class="password-toggle" aria-label="Passwort anzeigen" aria-pressed="false" aria-controls="password"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path id="eye-slash" d="M3 3l18 18" style="display:none"/></svg></button></div><button id="submit">Anmelden</button></form><p id="msg" role="status"></p><a href="/">Zurück zur Website</a></main><script>
const passwordField=document.getElementById("password"),togglePassword=document.getElementById("toggle-password");
togglePassword.addEventListener("click",()=>{const show=passwordField.type==="password";passwordField.type=show?"text":"password";togglePassword.setAttribute("aria-label",show?"Passwort verbergen":"Passwort anzeigen");togglePassword.setAttribute("aria-pressed",String(show));document.getElementById("eye-slash").style.display=show?"":"none";});
document.getElementById("login").addEventListener("submit",async e=>{e.preventDefault();const button=document.getElementById("submit"),msg=document.getElementById("msg"),password=document.getElementById("password");button.disabled=true;msg.textContent="";try{const r=await fetch("/admin/login",{method:"POST",headers:{"Content-Type":"application/json","X-DF-Admin":"1"},body:JSON.stringify({email:document.getElementById("email").value,password:password.value})});const j=await r.json();if(!r.ok)throw Error(j.error||"Anmeldung fehlgeschlagen.");password.value="";location.replace("/admin");}catch(e){msg.textContent=e.message;button.disabled=false;}});
</script></body></html>`;
export function loginPage(env){
 if(!configured(env))return json({error:"Administratorzugang noch nicht konfiguriert. ADMIN_PASSWORD muss mindestens 12 Zeichen enthalten."},503);
 return new Response(loginHtml,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
}
export async function login(request,env){
 if(request.method!=="POST")return json({error:"Methode nicht erlaubt"},405);
 if(!sameOrigin(request)||!request.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"Unzulässige Anfrage"},403);
 if(!configured(env))return json({error:"Administratorzugang nicht eingerichtet."},503);
 let body;try{const raw=await request.text();if(raw.length>4096)return json({error:"Anfrage zu groß"},413);body=JSON.parse(raw);}catch{return json({error:"Ungültige Anfrage"},400);}
 if(!body||typeof body.email!=="string"||typeof body.password!=="string"||body.email.length>254||body.password.length>1024)return json({error:"Ungültige Eingabe"},400);
 await ensure(env.DB);
 const now=Math.floor(Date.now()/1000),window=Math.floor(now/600),bucket=String(window);
 // Atomic account-wide counter, shared by every Worker instance. A fixed window
 // bounds guesses even if an attacker rotates IP addresses.
 const row=await env.DB.prepare("INSERT INTO admin_login_limit(bucket,attempts) VALUES (?,1) ON CONFLICT(bucket) DO UPDATE SET attempts=MIN(attempts+1,13) RETURNING attempts").bind(bucket).first();
 if(!row||row.attempts>12)return json({error:"Zu viele Anmeldeversuche. Bitte später erneut versuchen."},429,{"Retry-After":String(600-now%600)});
 const email=body.email.trim().toLowerCase(),owner=email===adminEmail(env);
 let memberId=null;
 if(owner){if(!await equal(body.password,env.ADMIN_PASSWORD))return json({error:"E-Mail-Adresse oder Passwort falsch."},401);}
 else{await ensureV2(env.DB);memberId=await memberLogin(env.DB,email,body.password);if(!memberId)return json({error:"E-Mail-Adresse oder Passwort falsch."},401);}
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),hash=await sessionHash(token,env);
 await env.DB.batch([
 env.DB.prepare("DELETE FROM admin_sessions WHERE expires_at<=?").bind(now),
 env.DB.prepare("DELETE FROM admin_login_limit WHERE CAST(bucket AS INTEGER)<?").bind(window-2),
 owner?env.DB.prepare("INSERT INTO admin_sessions(token_hash,expires_at) VALUES (?,?)").bind(hash,now+TTL):env.DB.prepare("INSERT INTO member_admin_sessions(token_hash,account_id,expires_at) VALUES (?,?,?)").bind(hash,memberId,now+TTL),
 env.DB.prepare("DELETE FROM admin_login_limit WHERE bucket=?").bind(bucket)
 ]);
 return json({ok:true},200,{"Set-Cookie":cookie(token,TTL)});
}
export async function logout(request,env){
 if(request.method!=="POST"||!sameOrigin(request))return json({error:"Unzulässige Anfrage"},403);
 const token=tokenFrom(request);
 if(token&&configured(env)){await ensureV2(env.DB);const h=await sessionHash(token,env);await env.DB.batch([env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(h),env.DB.prepare("DELETE FROM member_admin_sessions WHERE token_hash=?").bind(h)]);}
 return json({ok:true},200,{"Set-Cookie":cookie("",0)});
}
