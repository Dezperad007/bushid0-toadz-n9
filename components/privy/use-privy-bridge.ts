"use client"

import { useContext } from "react"
import { PrivyBridgeContext } from "@/lib/privy/react-context"

/** Safe in every environment: the default is the disabled legacy wallet flow. */
export function useOptionalPrivyBridge() {
  return useContext(PrivyBridgeContext)
}
