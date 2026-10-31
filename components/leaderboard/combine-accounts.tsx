"use client"

import { useCallback, useEffect, useState } from "react"
import { authFetch } from "@/lib/auth-fetch"

type Preview = { primaryFid: number; eligible: number[]; pending: number[] }
type State =
  | { kind: "loading" }
  | { kind: "hidden" }
  | { kind: "ready"; preview: Preview }
  | { kind: "working"; preview: Preview }
  | { kind: "done"; combined: { fid: number; points: number }[]; pending: number[] }
  | { kind: "error"; message: string; preview?: Preview }

/**
 * "Combine my accounts": only rendered when the signed-in fid shares a wallet with another fid.
 * GET previews which linked fids can merge now (Neynar shows the shared wallet on both) and which are pending.
 */
export function CombineAccounts({ sdk, fid, onCombined }: { sdk: unknown; fid: number | null; onCombined?: () => void }) {
  const [state, setState] = useState<State>({ kind: "loading" })

  const load = useCallback(async () => {
    if (!fid) return setState({ kind: "hidden" })
    try {
      const res = await authFetch(sdk, "/api/profile/combine-linked")
      if (!res.ok) return setState({ kind: "hidden" })
      const p = (await res.json()) as Preview
      setState(p.eligible?.length || p.pending?.length ? { kind: "ready", preview: p } : { kind: "hidden" })
    } catch {
      setState({ kind: "hidden" })
    }
  }, [fid, sdk])

  useEffect(() => {
    void load()
  }, [load])

  if (state.kind === "loading" || state.kind === "hidden") return null

  const combine = async (preview: Preview) => {
    setState({ kind: "working", preview })
    try {
      const res = await authFetch(sdk, "/api/profile/combine-linked", { method: "POST" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body?.error || `failed (${res.status})`)
      setState({ kind: "done", combined: body.combined ?? [], pending: body.pending ?? [] })
      onCombined?.()
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "something went wrong", preview })
    }
  }

  const preview = "preview" in state ? state.preview : undefined
  const fids = (l: number[]) => l.map((f) => `#${f}`).join(", ")

  return (
    <section
      aria-live="polite"
      className="mb-6 rounded-xl border border-[#e0b23a]/40 bg-[linear-gradient(160deg,rgba(22,82,240,0.18),#001F3F)] p-4 shadow-[0_0_24px_-10px_rgba(224,178,58,0.6)]"
    >
      <h3 className="font-serif text-sm tracking-[0.18em] text-[#e0b23a]">🐸 COMBINE MY ACCOUNTS</h3>

      {state.kind === "done" ? (
        <div className="mt-2 text-sm text-sky-100/90">
          {state.combined.length > 0 ? (
            <p>
              The pond is one. Folded{" "}
              <b className="text-white">
                {state.combined.reduce((s, c) => s + c.points, 0).toLocaleString()} points
              </b>{" "}
              from {fids(state.combined.map((c) => c.fid))} into this account. Your rank updates below.
            </p>
          ) : (
            <p>Nothing new to fold in. Patience, toad.</p>
          )}
          {state.pending.length > 0 && <PendingNote list={fids(state.pending)} />}
        </div>
      ) : (
        <div className="mt-2 space-y-2 text-sm text-sky-100/85">
          <p>
            One wallet, more than one Farcaster account. Combine them and the leaderboard shows a single toad: the
            linked accounts&apos; points are added to this one (fid #{preview?.primaryFid ?? fid}) and they stop
            showing as separate entries. Nothing onchain moves.
          </p>
          {preview && preview.eligible.length > 0 && (
            <p>
              Ready to combine: <b className="text-white">{fids(preview.eligible)}</b>
            </p>
          )}
          {preview && preview.pending.length > 0 && <PendingNote list={fids(preview.pending)} />}
          {state.kind === "error" && (
            <p role="alert" className="rounded-md border border-red-400/40 bg-red-500/10 px-2 py-1 text-red-200">
              The scroll would not seal: {state.message}. Try again in a moment.
            </p>
          )}
          {preview && preview.eligible.length > 0 && (
            <button
              type="button"
              disabled={state.kind === "working"}
              onClick={() => combine(preview)}
              className="mt-1 w-full rounded-lg bg-[#1652F0] px-4 py-2 font-semibold text-white transition hover:bg-[#2a66ff] disabled:opacity-60"
            >
              {state.kind === "working" ? "Combining…" : "Combine my accounts"}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function PendingNote({ list }: { list: string }) {
  return (
    <p className="rounded-md border border-[#e0b23a]/30 bg-[#e0b23a]/10 px-2 py-1 text-[#fff1b8]">
      Waiting on {list}: Neynar doesn&apos;t yet show the shared wallet verified on that account. Verify the same
      wallet in Farcaster settings, then come back.
    </p>
  )
}
