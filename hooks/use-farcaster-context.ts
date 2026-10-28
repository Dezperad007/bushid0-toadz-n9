"use client"

import { useState, useEffect, useCallback } from "react"
import type { FrameContext } from "@/types/farcaster"

export function useFarcasterContext(sdk: any) {
  const [context, setContext] = useState<FrameContext | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const extractContext = useCallback(async () => {
    if (!sdk) {
      setIsLoading(false)
      return
    }

    try {
      setError(null)

      // Access context directly from SDK (it's now a property, not a function)
      const rawContext = sdk.context

      if (!rawContext) {
        console.log("No context available from SDK")
        setContext(null)
        setIsLoading(false)
        return
      }

      console.log("Raw context from SDK:", rawContext)

      // Validate and structure the context according to official types
      const structuredContext: FrameContext = {
        user: {
          fid: rawContext.user?.fid || 0,
          username: rawContext.user?.username,
          displayName: rawContext.user?.displayName,
          pfpUrl: rawContext.user?.pfpUrl || rawContext.user?.pfp,
          bio: rawContext.user?.bio,
          location: rawContext.user?.location,
        },
        location: rawContext.location,
        client: {
          clientFid: rawContext.client?.clientFid || 0,
          added: Boolean(rawContext.client?.added),
          safeAreaInsets: rawContext.client?.safeAreaInsets,
          notificationDetails: rawContext.client?.notificationDetails,
        },
      }

      // Only set context if we have a valid user FID
      if (structuredContext.user.fid > 0) {
        setContext(structuredContext)
        console.log("Structured context:", structuredContext)
      } else {
        console.log("No valid user FID found in context")
        setContext(null)
      }
    } catch (error) {
      console.error("Error extracting context:", error)
      setError(error instanceof Error ? error.message : "Unknown error")
      setContext(null)
    } finally {
      setIsLoading(false)
    }
  }, [sdk])

  useEffect(() => {
    extractContext()
  }, [extractContext])

  return {
    context,
    isLoading,
    error,
    refetch: extractContext,
  }
}
