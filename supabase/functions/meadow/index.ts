import api from "./handler.mjs";

const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
let key = "";

Deno.serve(async req => {
    try {
        if (!key) {
            const result = await fetch(url + "/rest/v1/rpc/meadow_key", {
                method:"POST", body:"{}", headers:{apikey:service,Authorization:"Bearer " + service,"Content-Type":"application/json"}
            });
            if (!result.ok) throw Error();
            key = await result.json();
        }
        return await api(req, {
            SUPABASE_URL:url, SERVICE:service, SUPABASE_PUBLISHABLE_KEY:anon, BOOKING_KEY:key,
            ip:req.headers.get("x-meadow-ip") || req.headers.get("cf-connecting-ip") || "unknown"
        });
    } catch {
        return Response.json({error:"Service unavailable."},{status:503});
    }
});
