"use client"

export const PRIVY_PICKER_EVENT = "bt-privy-picker-open"

export function openPrivyWalletPicker(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PRIVY_PICKER_EVENT))
}
