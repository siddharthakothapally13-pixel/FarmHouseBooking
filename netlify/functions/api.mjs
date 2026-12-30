import stays from "../../data/stays.json" with { type:"json" };
import reviews from "../../data/reviews.json" with { type:"json" };
import gallery from "../../data/gallery.json" with { type:"json" };
const catalogue = { stays, reviews, gallery };
export const config = { path: "/api/*" };

export default async function api(req, context) {
    const url = new URL(req.url);
    const route = url.pathname.slice(5);
    const headers = { "Cache-Control": "private, no-store" };
    if (req.method === "GET" && Object.hasOwn(catalogue, route)) {
        return Response.json({ [route]:catalogue[route] }, {headers});
    }
    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = process.env;
    try {
        if (!["GET","POST"].includes(req.method)) return new Response(null,{status:405});
        const body = req.method === "POST" ? await req.arrayBuffer() : undefined;
        if (body?.byteLength > 16384) return Response.json({error:"Request too large."},{status:413,headers});
        const session = /(?:^|;\s*)mh_owner=([A-Za-z0-9_.-]+)/.exec(req.headers.get("cookie") || "")?.[1];
        const result = await fetch(SUPABASE_URL + "/functions/v1/meadow" + url.pathname + url.search, {
            method:req.method, body, redirect:"error", signal:AbortSignal.timeout(18000),
            headers:{
                apikey:SUPABASE_PUBLISHABLE_KEY,
                "content-type":req.headers.get("content-type") || "application/octet-stream",
                "x-meadow-ip":context.ip,
                "x-meadow-session":session || ""
            }
        });
        const cookie = result.headers.get("x-meadow-cookie");
        if (cookie) headers["Set-Cookie"] = cookie;
        const data = await result.json();
        if (result.status >= 500) throw Error();
        return Response.json(data,{status:result.status,headers});
    } catch {
        return Response.json({error:"Booking service unavailable. Please retry."},{status:503,headers});
    }
}
