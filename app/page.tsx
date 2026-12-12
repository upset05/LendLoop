"use client";
import { useState } from "react";
import { useAuth, SignInButton, UserButton } from "@clerk/nextjs";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { ConvexReactClient, useQuery, useMutation } from "convex/react";
import { anyApi } from "convex/server";
const client = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
export default function Page() {
  return (
    <ConvexProviderWithClerk client={client} useAuth={useAuth}>
      <Board />
    </ConvexProviderWithClerk>
  );
}
function Board() {
  const b = useQuery(anyApi.board.read, {}),
    listing = useMutation(anyApi.board.listing),
    request = useMutation(anyApi.board.request),
    decide = useMutation(anyApi.board.decide);
  const [tab, set] = useState("All tools"),
    [cat, filter] = useState(""),
    [msg, note] = useState("");
  async function act(p: Promise<unknown>, f?: HTMLFormElement) {
    try {
      await p;
      note("Saved");
      f?.reset();
    } catch {
      note("Could not save. Check dates, permissions and availability.");
    }
  }
  function editor(t?: any) {
    return (
      <details>
        <summary>{t ? "Edit listing" : "+ List a tool"}</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            act(
              listing({
                id: t?._id,
                action: "save",
                data: Object.fromEntries(new FormData(f)),
              }),
              f,
            );
          }}
        >
          {["name", "category", "condition", "description"].map((k) => (
            <label key={k}>
              {k}
              <input name={k} defaultValue={t?.[k]} maxLength={240} required />
            </label>
          ))}
          <button>Save</button>
        </form>
      </details>
    );
  }
  const signed = !!b?.loans;
  return (
    <main>
      <header>
        <strong>↻ LendLoop</strong>
        {signed ? (
          <UserButton />
        ) : (
          <SignInButton mode="modal">
            <button>Sign in to lend or borrow</button>
          </SignInButton>
        )}
      </header>
      <h1>
        Borrow nearby.
        <br />
        Share what you have.
      </h1>
      {!b ? (
        "Loading…"
      ) : (
        <>
          {signed && (
            <>
              {editor()}
              <nav>
                {[
                  "All tools",
                  "My listings",
                  "My requests",
                  "Incoming requests",
                  ...(b.admin ? ["All loans"] : []),
                ].map((x) => (
                  <button
                    key={x}
                    aria-pressed={tab === x}
                    onClick={() => set(x)}
                  >
                    {x}
                  </button>
                ))}
              </nav>
            </>
          )}
          <p role="status">{msg}</p>
          {!signed || tab === "All tools" || tab === "My listings" ? (
            <>
              <select
                aria-label="Category"
                value={cat}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All categories</option>
                {Array.from(
                  new Set<string>(b.tools.map((t: any) => t.category)),
                ).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <section>
                {b.tools
                  .filter(
                    (t: any) =>
                      (!signed || tab !== "My listings" || t.mine) &&
                      (!cat || t.category === cat),
                  )
                  .map((t: any, i: number) => (
                    <article key={t._id || i}>
                      <small>{t.category}</small>
                      <h2>{t.name}</h2>
                      {signed && (
                        <>
                          <b>
                            {t.busy ? "On loan" : "Available"}{" "}
                            {t.trusted ? " · Trusted Lender" : ""}
                          </b>
                          <p>
                            {t.condition} — {t.description}
                          </p>
                          {t.mine
                            ? editor(t)
                            : !t.busy && (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    act(
                                      request({
                                        tool: t._id,
                                        ...Object.fromEntries(
                                          new FormData(e.currentTarget),
                                        ),
                                      }),
                                      e.currentTarget,
                                    );
                                  }}
                                >
                                  <label>
                                    From
                                    <input required type="date" name="start" />
                                  </label>
                                  <label>
                                    Through
                                    <input required type="date" name="end" />
                                  </label>
                                  <button>Request</button>
                                </form>
                              )}
                          {(t.mine || b.admin) && (
                            <button
                              onClick={() =>
                                confirm(
                                  "Remove listing and decline pending requests?",
                                ) &&
                                act(listing({ action: "delete", id: t._id }))
                              }
                            >
                              Remove
                            </button>
                          )}
                          {b.admin && !t.trusted && (
                            <button
                              onClick={() =>
                                act(listing({ action: "trust", id: t._id }))
                              }
                            >
                              Trust lender
                            </button>
                          )}
                        </>
                      )}
                    </article>
                  ))}
              </section>
            </>
          ) : (
            <section>
              {b.loans
                .filter(
                  (l: any) =>
                    tab === "All loans" ||
                    (tab === "My requests" ? l.outgoing : l.incoming),
                )
                .map((l: any) => (
                  <article key={l.id}>
                    <small>{l.status}</small>
                    <h2>{l.name}</h2>
                    {l.start} → {l.end}
                    <p>{l.activity.join(" / ")}</p>
                    {l.incoming &&
                      (l.status === "pending"
                        ? ["approved", "declined"]
                        : l.status === "approved"
                          ? ["returned"]
                          : []
                      ).map((status) => (
                        <button
                          key={status}
                          onClick={() => act(decide({ id: l.id, status }))}
                        >
                          {status === "approved"
                            ? "Approve & decline others"
                            : status === "declined"
                              ? "Decline"
                              : "Mark returned"}
                        </button>
                      ))}
                  </article>
                ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}
