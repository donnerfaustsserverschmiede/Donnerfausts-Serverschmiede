export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      if (request.method !== "GET") return new Response(null, {status:405, headers:{Allow:"GET"}});
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        return Response.json({database: result?.ok === 1 ? "connected" : "unavailable"}, {status:result?.ok === 1 ? 200 : 503, headers:{"Cache-Control":"no-store"}});
      } catch {
        return Response.json({database:"unavailable"}, {status:503,headers:{"Cache-Control":"no-store"}});
      }
    }
    if (url.pathname.startsWith("/api/")) return new Response("Not found", {status:404});
    return env.ASSETS.fetch(request);
  }
};
