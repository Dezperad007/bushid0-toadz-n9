"use client"

import { useState } from "react"
import useSWR from "swr"
import { Check, Pencil, Plus, Trash2, Wallet, X } from "lucide-react"
import type { SavedWallet } from "@/app/api/vault/wallets/route"
import { MAX_SAVED_WALLETS } from "@/lib/tobyworld-nfts"
import { rememberVaultOwnerKey, vaultOwnerHeaders } from "@/lib/vault-owner-client"

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/
export const MAX_WALLETS = MAX_SAVED_WALLETS

export interface VaultWallet {
  address: string
  label: string | null
  /** Saved rows have an id; the connected wallet and a one-off peek do not. */
  id?: string
  kind: "saved" | "connected" | "peek"
}

export function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

export function walletDisplayName(w: { address: string; label: string | null } | undefined, address: string) {
  return w?.label || shortAddress(address)
}

type WalletsResponse = { wallets: SavedWallet[]; ownerKey?: string | null }

const fetcher = async (url: string) => {
  const res = await fetch(url, { headers: vaultOwnerHeaders() })
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error || "Failed to load saved wallets")
  rememberVaultOwnerKey(json?.ownerKey)
  return json as WalletsResponse
}

export function useSavedWallets() {
  return useSWR("/api/vault/wallets", fetcher, { revalidateOnFocus: false })
}

/** Combine saved rows, the live connected wallet, and a transient peek into one de-duplicated list. */
export function buildWalletList(
  saved: SavedWallet[],
  connectedAddress: string | null,
  peek: string | null,
): VaultWallet[] {
  const savedSet = new Set(saved.map((w) => w.address))
  const connected = connectedAddress?.toLowerCase() ?? null
  const peekLower = peek?.toLowerCase() ?? null
  return [
    ...saved.map((w) => ({ id: w.id, address: w.address, label: w.label, kind: "saved" as const })),
    ...(connected && !savedSet.has(connected) ? [{ address: connected, label: "Connected", kind: "connected" as const }] : []),
    ...(peekLower && !savedSet.has(peekLower) && peekLower !== connected
      ? [{ address: peekLower, label: null, kind: "peek" as const }]
      : []),
  ]
}

interface WalletManagerProps {
  wallets: VaultWallet[]
  isLoading: boolean
  loadError: boolean
  mutate: ReturnType<typeof useSavedWallets>["mutate"]
  /** null = every wallet combined. */
  focus: string | null
  onFocusChange: (address: string | null) => void
  onPeek: (address: string | null) => void
  /** Per-wallet artifact counts from the holdings result, keyed by lowercase address. */
  counts?: Record<string, number>
}

export function WalletManager({
  wallets,
  isLoading,
  loadError,
  mutate,
  focus,
  onFocusChange,
  onPeek,
  counts,
}: WalletManagerProps) {
  const [input, setInput] = useState("")
  const [managing, setManaging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const savedCount = wallets.filter((w) => w.kind === "saved").length
  // The connected wallet is always queried live, so it never counts toward the limit.
  const trimmed = input.trim()
  const isValid = ADDRESS_RE.test(trimmed)
  const atCap = savedCount >= MAX_WALLETS

  async function request(method: string, url: string, body?: unknown) {
    setBusy(true)
    setFormError(null)
    try {
      const res = await fetch(url, {
        method,
        headers: vaultOwnerHeaders(body ? { "content-type": "application/json" } : undefined),
        body: body ? JSON.stringify(body) : undefined,
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json?.error || "Request failed")
      rememberVaultOwnerKey(json?.ownerKey)
      await mutate(json, { revalidate: false })
      return true
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Something went wrong")
      return false
    } finally {
      setBusy(false)
    }
  }

  async function save(address: string, label?: string | null) {
    const lower = address.toLowerCase()
    const ok = await request("POST", "/api/vault/wallets", { address: lower, label })
    if (ok) {
      setInput("")
      onPeek(null)
    }
  }

  async function remove(w: VaultWallet) {
    if (w.kind === "peek") {
      onPeek(null)
      if (focus === w.address) onFocusChange(null)
      return
    }
    if (!w.id) return
    const ok = await request("DELETE", `/api/vault/wallets?id=${encodeURIComponent(w.id)}`)
    if (ok && focus === w.address) onFocusChange(null)
  }

  async function rename(w: VaultWallet, label: string) {
    if (!w.id) return
    await request("PATCH", "/api/vault/wallets", { id: w.id, label })
  }

  const total = counts?.ALL ?? wallets.reduce((s, w) => s + (counts?.[w.address.toLowerCase()] ?? 0), 0)

  return (
    <section className="rounded-sm border border-[#e0b23a]/30 bg-[#000d1a]/85 p-4 sm:p-5" aria-labelledby="wallets-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="wallets-heading" className="flex items-center gap-2 font-serif text-sm tracking-[0.2em] text-[#e0b23a]">
          <Wallet className="h-4 w-4" aria-hidden="true" />
          WALLETS
          <span className="text-gray-500">
            {savedCount}/{MAX_WALLETS} added
          </span>
        </h2>
        {savedCount > 0 && (
          <button
            type="button"
            onClick={() => setManaging((m) => !m)}
            aria-pressed={managing}
            className="rounded px-2 py-1 text-xs text-gray-400 transition-colors hover:text-white"
          >
            {managing ? "Done" : "Manage"}
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="mt-3 flex gap-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-8 w-28 animate-pulse rounded-full bg-[#e0b23a]/15" />
          ))}
        </div>
      ) : wallets.length === 0 ? (
        <p className="mt-3 text-xs leading-relaxed text-gray-400 text-pretty">
          Add every wallet you hold TobyWorld assets in, up to {MAX_WALLETS}. They&apos;re remembered on this device
          so you only enter them once.
        </p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2" role="list">
          {wallets.length > 1 && (
            <li>
              <WalletChip
                active={focus === null}
                onClick={() => onFocusChange(null)}
                title="All wallets"
                count={counts ? total : undefined}
                emphasis
              />
            </li>
          )}
          {wallets.map((w) => (
            <li key={w.address}>
              <WalletChip
                active={focus === w.address}
                onClick={() => onFocusChange(focus === w.address ? null : w.address)}
                title={walletDisplayName(w, w.address)}
                subtitle={w.label ? shortAddress(w.address) : undefined}
                count={counts?.[w.address.toLowerCase()]}
                kind={w.kind}
                managing={managing}
                busy={busy}
                onRemove={() => remove(w)}
                onSave={w.kind !== "saved" && !atCap ? () => save(w.address, w.kind === "connected" ? "Main" : null) : undefined}
                onRename={w.kind === "saved" ? (label) => rename(w, label) : undefined}
              />
            </li>
          ))}
        </ul>
      )}

      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row lg:flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          if (isValid && !atCap) save(trimmed)
        }}
      >
        <label htmlFor="vault-add-wallet" className="sr-only">
          Wallet address
        </label>
        <input
          id="vault-add-wallet"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="0x… add a wallet"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={trimmed.length > 0 && !isValid}
          className="min-h-11 min-w-0 flex-1 rounded border border-[#e0b23a]/30 bg-[#000d1a] px-3 py-2 font-mono text-xs text-white placeholder:text-gray-600 focus:border-[#e0b23a] focus:outline-none"
        />
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={!isValid || busy || atCap}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded bg-[#e0b23a] px-4 py-2 text-sm text-[#001F3F] transition-colors hover:bg-[#f0c75a] disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-400 sm:flex-none"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add wallet
          </button>
          <button
            type="button"
            disabled={!isValid || busy}
            onClick={() => {
              onPeek(trimmed.toLowerCase())
              onFocusChange(trimmed.toLowerCase())
              setInput("")
            }}
            title="Look without adding"
            className="min-h-11 flex-1 rounded border border-[#e0b23a]/40 px-4 py-2 text-sm text-white transition-colors hover:bg-[#e0b23a]/15 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
          >
            Peek
          </button>
        </div>
      </form>
      {(formError || loadError) && (
        <p role="alert" className="mt-2 text-xs text-amber-300">
          {formError ?? "Saved wallets are unavailable right now; you can still peek at addresses."}
        </p>
      )}
      {atCap && !formError && <p className="mt-2 text-xs text-gray-500">Wallet limit reached. Remove one to add another.</p>}
    </section>
  )
}

interface WalletChipProps {
  active: boolean
  onClick: () => void
  title: string
  subtitle?: string
  count?: number
  kind?: VaultWallet["kind"]
  emphasis?: boolean
  managing?: boolean
  busy?: boolean
  onRemove?: () => void
  onSave?: () => void
  onRename?: (label: string) => void
}

function WalletChip({
  active,
  onClick,
  title,
  subtitle,
  count,
  kind,
  emphasis,
  managing,
  busy,
  onRemove,
  onSave,
  onRename,
}: WalletChipProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")

  if (editing && onRename) {
    return (
      <form
        className="flex items-center gap-1 rounded-full border border-[#e0b23a] bg-[#000d1a] py-1 pl-3 pr-1"
        onSubmit={(e) => {
          e.preventDefault()
          onRename(draft)
          setEditing(false)
        }}
      >
        <label htmlFor={`rename-${title}`} className="sr-only">
          Wallet label
        </label>
        <input
          id={`rename-${title}`}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={32}
          placeholder="Label"
          className="w-24 bg-transparent text-xs text-white placeholder:text-gray-600 focus:outline-none"
        />
        <button type="submit" aria-label="Save label" className="rounded-full p-1 text-[#e0b23a] hover:bg-[#e0b23a]/15">
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Cancel"
          onClick={() => setEditing(false)}
          className="rounded-full p-1 text-gray-400 hover:bg-[#e0b23a]/15"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>
    )
  }

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-full border py-1 pl-1 pr-1 text-xs transition-colors ${
        active
          ? "border-[#e0b23a] bg-[#e0b23a]/15 text-white"
          : "border-[#e0b23a]/30 bg-[#000d1a] text-gray-300 hover:border-[#e0b23a]/60"
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className="flex items-center gap-2 rounded-full py-0.5 pl-2 pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e0b23a]"
      >
        <span className={`${emphasis ? "font-serif tracking-wide" : subtitle ? "" : "font-mono"} leading-none`}>
          {title}
        </span>
        {subtitle && <span className="font-mono text-[10px] leading-none text-gray-500">{subtitle}</span>}
        {kind === "peek" && <span className="text-[10px] uppercase tracking-wider text-gray-500">peek</span>}
        {count !== undefined && (
          <span
            className={`rounded-full px-1.5 text-[10px] leading-4 ${
              active ? "bg-[#e0b23a] text-[#001F3F]" : "bg-[#e0b23a]/15 text-[#fff1b8]"
            }`}
          >
            {count}
          </span>
        )}
      </button>

      {onSave && (
        <button
          type="button"
          onClick={onSave}
          disabled={busy}
          aria-label={`Add ${title}`}
          title="Add to your vault"
          className="rounded-full p-1 text-[#fff1b8] hover:bg-[#e0b23a]/20 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {managing && onRename && (
        <button
          type="button"
          onClick={() => {
            setDraft(subtitle ? title : "")
            setEditing(true)
          }}
          aria-label={`Rename ${title}`}
          className="rounded-full p-1 text-gray-400 hover:bg-[#e0b23a]/20 hover:text-white"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      {(managing || kind === "peek") && onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          aria-label={`Remove ${title}`}
          className="rounded-full p-1 text-gray-400 hover:bg-red-500/20 hover:text-red-300 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
