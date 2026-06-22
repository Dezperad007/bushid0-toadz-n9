"use client"

import { useState, useEffect } from "react"

export function useCapabilities(sdk: any) {
  const [capabilities, setCapabilities] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const loadCapabilities = async () => {
      if (!sdk) {
        setIsLoading(false)
        return
      }

      try {
        setError(null)
        const caps = await Promise.race([
          sdk.getCapabilities(),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Capabilities timeout")), 3000)),
        ])
        setCapabilities(caps || [])
      } catch (error) {
        console.error("Failed to get capabilities:", error)
        setError(error instanceof Error ? error.message : "Unknown error")
        setCapabilities([])
      } finally {
        setIsLoading(false)
      }
    }

    loadCapabilities()
  }, [sdk])

  return { capabilities, isLoading, error }
}
