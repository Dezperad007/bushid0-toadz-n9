"use client"

import { VAULT_OWNER_HEADER } from "@/lib/vault-identity-shared"

const STORAGE_KEY = "tw_vault_owner"

function readStoredKey(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function rememberVaultOwnerKey(key: unknown) {
  if (typeof key !== "string" || !key) return
  try {
    window.localStorage.setItem(STORAGE_KEY, key)
  } catch {
    // Storage blocked; the cookie fallback still applies.
  }
}

/** Headers for any /api/vault/* call so the server can find this visitor's list without relying on cookies. */
export function vaultOwnerHeaders(extra?: Record<string, string>): Record<string, string> {
  const key = readStoredKey()
  return { ...(extra ?? {}), ...(key ? { [VAULT_OWNER_HEADER]: key } : {}) }
}
