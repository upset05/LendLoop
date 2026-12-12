import { httpRouter, httpActionGeneric, anyApi } from "convex/server";
import { sign } from "./bridge";
const http = httpRouter();
http.route({
  path: "/automation",
  method: "POST",
  handler: httpActionGeneric(async (c, r) => {
    const { data, mac } = await r.json();
    if (
      typeof data !== "string" ||
      typeof mac !== "string" ||
      mac.length !== 64
    )
      return new Response(null, { status: 401 });
    const expected = await sign(data, process.env.IN_SECRET!);
    let diff = 0;
    for (let i = 0; i < 64; i++)
      diff |= mac.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff) return new Response(null, { status: 401 });
    const { op, time, key } = JSON.parse(data);
    if (!Number.isSafeInteger(time) || Math.abs(Date.now() - time) > 300000)
      return new Response(null, { status: 401 });
    if (op === "overdue")
      return Response.json({
        keys: await c.runQuery(anyApi.board.overdue, {}),
      });
    if (op !== "deliver") return new Response(null, { status: 400 });
    await c.runMutation(anyApi.board.deliver, { key });
    return Response.json({ ok: true });
  }),
});
export default http;
