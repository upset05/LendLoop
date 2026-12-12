import { convexTest } from "convex-test";
import { test, expect } from "vitest";
import { anyApi } from "convex/server";
import schema from "./convex/schema";
const modules = {
  "./convex/http.ts": () => import("./convex/http"),
  "./convex/_generated/api.ts": async () => ({}),
  "./convex/board.ts": () => import("./convex/board"),
  "./convex/bridge.ts": () => import("./convex/bridge"),
};
test("private listings, ownership, borrowing and replay", async () => {
  const t = convexTest(schema, modules),
    a = t.withIdentity({ subject: "a" }),
    b = t.withIdentity({ subject: "b" }),
    api = anyApi.board;
  const data = {
    name: "Drill",
    category: "Power",
    condition: "Good",
    description: "Battery included",
  };
  await a.mutation(api.listing, { action: "save", data });
  expect((await t.query(api.read, {})).tools).toEqual([
    { name: "Drill", category: "Power" },
  ]);
  const tool = (await a.query(api.read, {})).tools[0]._id;
  for (const action of ["delete", "trust", "save"])
    await expect(
      b.mutation(api.listing, { id: tool, action, data }),
    ).rejects.toThrow();
  const args = { tool, start: "2099-01-01", end: "2099-01-02" };
  await expect(a.mutation(api.request, args)).rejects.toThrow();
  await b.mutation(api.request, args);
  const id = (await a.query(api.read, {})).loans[0].id;
  await expect(
    b.mutation(api.decide, { id, status: "approved" }),
  ).rejects.toThrow();
  await a.mutation(api.decide, { id, status: "approved" });
  await t.run(async (c) => c.db.patch(id, { end: "2000-01-01" }));
  const [key] = await t.query(api.overdue, {});
  await t.mutation(api.deliver, { key });
  await t.mutation(api.deliver, { key });
  expect(
    (await b.query(api.read, {})).loans[0].activity.filter((x: string) =>
      x.includes("Reminder"),
    ),
  ).toHaveLength(1);
  await a.mutation(api.decide, { id, status: "returned" });
  expect(await t.query(api.overdue, {})).toEqual([]);
});

test("automation HTTP endpoint accepts signed reads and rejects stale or altered requests", async () => {
  const { sign } = await import("./convex/bridge");
  const t = convexTest(schema, modules);
  const secret = crypto.randomUUID();
  const { vi } = await import("vitest");
  vi.stubEnv("IN_SECRET", secret);
  try {
    const post = async (time: number, change = false) => {
      const data = JSON.stringify({ time, op: "overdue" });
      const mac = await sign(data, secret);
      return t.fetch("/automation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: change ? data + " " : data, mac }),
      });
    };
    expect((await post(Date.now(), true)).status).toBe(401);
    expect((await post(0)).status).toBe(401);
    expect(await (await post(Date.now())).json()).toEqual({ keys: [] });
  } finally {
    vi.unstubAllEnvs();
  }
});
