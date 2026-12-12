import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
const s = v.string();
export default defineSchema({
  tools: defineTable({
    owner: s,
    name: s,
    category: s,
    condition: s,
    description: s,
    removed: v.boolean(),
  }),
  loans: defineTable({
    tool: v.id("tools"),
    owner: s,
    borrower: s,
    start: s,
    end: s,
    status: s,
  }),
  trusted: defineTable({ owner: s }).index("by_owner", ["owner"]),
  events: defineTable({
    loan: v.id("loans"),
    key: s,
    kind: s,
    recipient: s,
    delivered: v.boolean(),
    attempts: v.number(),
  }).index("by_key", ["key"]),
});
