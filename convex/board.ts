import {
  queryGeneric as query,
  mutationGeneric as mutation,
  internalMutationGeneric as im,
  internalQueryGeneric as iq,
  anyApi,
} from "convex/server";
import { v } from "convex/values";
const today = () => new Date().toISOString().slice(0, 10);
function date(x: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().startsWith(x)
  );
}
export const read = query({
  args: {},
  handler: async (c) => {
    const me = (await c.auth.getUserIdentity())?.subject,
      admin = !!me && me === process.env.ADMIN_ID;
    const loans = await c.db.query("loans").collect(),
      tools = (await c.db.query("tools").collect()).filter((t) => !t.removed);
    const busy = (id: string) =>
      loans.some((l) => l.tool === id && l.status === "approved");
    if (!me)
      return {
        tools: tools
          .filter((t) => !busy(t._id))
          .map(({ name, category }) => ({ name, category })),
      };
    const trusted = await c.db.query("trusted").collect(),
      events = await c.db.query("events").collect();
    return {
      admin,
      tools: tools.map(({ owner, removed, ...t }) => ({
        ...t,
        mine: owner === me,
        busy: busy(t._id),
        trusted: trusted.some((r) => r.owner === owner),
      })),
      loans: loans
        .filter((l) => admin || [l.owner, l.borrower].includes(me))
        .map((l) => ({
          id: l._id,
          name: tools.find((t) => t._id === l.tool)?.name || "Removed listing",
          incoming: l.owner === me,
          outgoing: l.borrower === me,
          start: l.start,
          end: l.end,
          status: l.status,
          activity: events
            .filter((e) => e.loan === l._id)
            .map(
              (e) =>
                e.kind +
                " · " +
                (e.delivered
                  ? "mock delivered"
                  : e.attempts >= 5
                    ? "failed"
                    : "queued"),
            ),
        })),
    };
  },
});
const s = v.string();
export const listing = mutation({
  args: {
    id: v.optional(v.id("tools")),
    action: s,
    data: v.optional(
      v.object({ name: s, condition: s, category: s, description: s }),
    ),
  },
  handler: async (c, { id, action, data }) => {
    const me = (await c.auth.getUserIdentity())?.subject;
    if (!me) throw Error("Sign in");
    const t = id ? await c.db.get(id) : null;
    if (id && (!t || t.removed)) throw Error("Listing unavailable");
    if (id && t && me === process.env.ADMIN_ID && action === "trust") {
      if (
        !(await c.db
          .query("trusted")
          .withIndex("by_owner", (q) => q.eq("owner", t.owner))
          .first())
      )
        await c.db.insert("trusted", { owner: t.owner });
      return;
    }
    if (
      t &&
      me !== t.owner &&
      !(me === process.env.ADMIN_ID && action === "delete")
    )
      throw Error("Owner only");
    if (id && action === "delete") {
      await c.db.patch(id, { removed: true });
      for (const l of await c.db.query("loans").collect())
        if (l.tool === id && l.status === "pending") {
          await c.db.patch(l._id, { status: "declined" });
          await notify(c, l, "declined");
        }
      return;
    }
    if (
      action !== "save" ||
      !data ||
      Object.values(data).some((x) => !x.trim() || x.length > 240)
    )
      throw Error("Check listing fields");
    if (id) await c.db.patch(id, data);
    else await c.db.insert("tools", { ...data, owner: me, removed: false });
  },
});
async function notify(c: any, l: any, kind: string) {
  const key = l._id + ":" + kind;
  await c.db.insert("events", {
    loan: l._id,
    key,
    kind,
    recipient: kind === "pending" ? l.owner : l.borrower,
    attempts: 0,
    delivered: false,
  });
  await c.scheduler.runAfter(0, anyApi.bridge.send, { key });
}
export const request = mutation({
  args: { tool: v.id("tools"), start: s, end: s },
  handler: async (c, a) => {
    const me = (await c.auth.getUserIdentity())?.subject,
      t = await c.db.get(a.tool);
    if (
      !me ||
      !t ||
      t.removed ||
      me === t.owner ||
      !date(a.start) ||
      !date(a.end) ||
      a.start < today() ||
      a.end < a.start
    )
      throw Error("Invalid request");
    if (
      (await c.db.query("loans").collect()).some(
        (l) =>
          l.tool === a.tool &&
          (l.status === "approved" ||
            (l.status === "pending" && l.borrower === me)),
      )
    )
      throw Error("Already reserved or requested");
    const loan = { ...a, borrower: me, owner: t.owner, status: "pending" };
    const id = await c.db.insert("loans", loan);
    await notify(c, { ...loan, _id: id }, "pending");
  },
});
export const decide = mutation({
  args: { id: v.id("loans"), status: s },
  handler: async (c, { id, status }) => {
    const me = (await c.auth.getUserIdentity())?.subject,
      l = await c.db.get(id);
    if (
      !me ||
      !l ||
      l.owner !== me ||
      !(l.status === "approved"
        ? status === "returned"
        : l.status === "pending" && ["approved", "declined"].includes(status))
    )
      throw Error("Invalid transition");
    if (status === "approved") {
      if (l.end < today()) throw Error("Expired");
      for (const other of await c.db.query("loans").collect())
        if (
          other.tool === l.tool &&
          other._id !== id &&
          other.status === "pending"
        ) {
          await c.db.patch(other._id, { status: "declined" });
          await notify(c, other, "declined");
        }
    }
    await c.db.patch(id, { status });
    await notify(c, l, status);
  },
});
export const claim = im({
  args: { key: s },
  handler: async (c, { key }) => {
    const e = await c.db
      .query("events")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (!e || e.delivered || e.attempts >= 5) return;
    await c.db.patch(e._id, { attempts: e.attempts + 1 });
    await c.scheduler.runAfter(30000 * 2 ** e.attempts, anyApi.bridge.send, {
      key,
    });
    return e.kind;
  },
});
export const overdue = iq({
  args: {},
  handler: async (c) =>
    (await c.db.query("loans").collect())
      .filter((l) => l.status === "approved" && l.end < today())
      .map((l) => l._id + ":overdue:" + today()),
});
export const deliver = im({
  args: { key: s },
  handler: async (c, { key }) => {
    const e = await c.db
      .query("events")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (e?.delivered) return;
    if (e) await c.db.patch(e._id, { delivered: true });
    else {
      const id = c.db.normalizeId("loans", key.split(":")[0]),
        l = id && (await c.db.get(id));
      if (
        !l ||
        l.status !== "approved" ||
        l.end >= today() ||
        key !== id + ":overdue:" + today()
      )
        throw Error("Inactive reminder");
      await c.db.insert("events", {
        loan: id,
        key,
        recipient: l.borrower,
        kind: "Reminder " + today(),
        attempts: 1,
        delivered: true,
      });
    }
    console.info("Mock notification delivered", key);
  },
});
