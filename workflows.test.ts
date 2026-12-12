import { test, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { sign } from "./convex/bridge";
test("both workflow signatures, tampering and expiry", async () => {
  const env = {
    IN_SECRET: crypto.randomUUID(),
    OUT_SECRET: crypto.randomUUID(),
  };
  function execute(file: string, index: number, body: any) {
    const script = JSON.parse(readFileSync("flows/" + file + ".json", "utf8"))
      .nodes[index].parameters.jsCode;
    return new Function("require", "$env", "$input", script)(
      createRequire(import.meta.url),
      env,
      { first: () => ({ json: body }) },
    );
  }
  const data = JSON.stringify({ key: "test", time: Date.now() }),
    mac = await sign(data, env.OUT_SECRET);
  const event = (body: any) => execute("Request notifications", 1, { body });
  expect(() => event({ data: data + " ", mac })).toThrow();
  const old = JSON.stringify({ key: "test", time: 0 }),
    oldMac = await sign(old, env.OUT_SECRET);
  expect(() => event({ data: old, mac: oldMac })).toThrow();
  for (const { json } of [
    ...event({ data, mac }),
    ...execute("Daily reminders", 1, {}),
    ...execute("Daily reminders", 3, { keys: ["first", "second"] }),
  ])
    expect(json.mac).toBe(await sign(json.data, env.IN_SECRET));
});
