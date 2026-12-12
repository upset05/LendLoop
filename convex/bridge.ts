import { internalActionGeneric, anyApi } from "convex/server";
import { v } from "convex/values";
export async function sign(payload: string, secret: string) {
  const enc = new TextEncoder();
  if (!secret) throw Error("Missing signing secret");
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return Array.from(
    new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payload))),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
export const send = internalActionGeneric({
  args: { key: v.string() },
  handler: async (c, { key }) => {
    const kind = await c.runMutation(anyApi.board.claim, { key });
    if (!kind) return;
    const data = JSON.stringify({ key, kind, time: Date.now() });
    const r = await fetch(process.env.N8N_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data,
        mac: await sign(data, process.env.OUT_SECRET!),
      }),
    });
    if (!r.ok) throw Error("Webhook rejected");
  },
});
