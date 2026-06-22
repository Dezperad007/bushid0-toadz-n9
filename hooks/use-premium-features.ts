"use client"

import { useState } from "react"

interface PaymentDetails {
  amount: string
  recipient: string
  reference: string
  currency: "USDC"
}

interface PremiumResponse<T> {
  data: T | null
  error: string | null
  paymentRequired: boolean
  paymentDetails: PaymentDetails | null
  loading: boolean
}

export function usePremiumFeatures() {
  const [loading, setLoading] = useState(false)

  async function callPremiumEndpoint<T>(endpoint: string, options: RequestInit = {}): Promise<PremiumResponse<T>> {
    setLoading(true)

    try {
      // First attempt - check if payment is required
      const response = await fetch(endpoint, options)

      if (response.status === 402) {
        // Payment required
        const paymentInfo = await response.json()
        setLoading(false)

        return {
          data: null,
          error: null,
          paymentRequired: true,
          paymentDetails: paymentInfo.payment,
          loading: false,
        }
      }

      if (!response.ok) {
        const error = await response.json()
        setLoading(false)

        return {
          data: null,
          error: error.message || "Request failed",
          paymentRequired: false,
          paymentDetails: null,
          loading: false,
        }
      }

      // Success - payment was already provided or not required
      const data = await response.json()
      setLoading(false)

      return {
        data,
        error: null,
        paymentRequired: false,
        paymentDetails: null,
        loading: false,
      }
    } catch (error) {
      setLoading(false)

      return {
        data: null,
        error: error instanceof Error ? error.message : "Unknown error",
        paymentRequired: false,
        paymentDetails: null,
        loading: false,
      }
    }
  }

  async function callWithPayment<T>(
    endpoint: string,
    transactionHash: string,
    options: RequestInit = {},
  ): Promise<PremiumResponse<T>> {
    setLoading(true)

    try {
      const response = await fetch(endpoint, {
        ...options,
        headers: {
          ...options.headers,
          "X-PAYMENT": transactionHash,
        },
      })

      if (!response.ok) {
        const error = await response.json()
        setLoading(false)

        return {
          data: null,
          error: error.message || "Request failed",
          paymentRequired: response.status === 402,
          paymentDetails: null,
          loading: false,
        }
      }

      const data = await response.json()
      setLoading(false)

      return {
        data,
        error: null,
        paymentRequired: false,
        paymentDetails: null,
        loading: false,
      }
    } catch (error) {
      setLoading(false)

      return {
        data: null,
        error: error instanceof Error ? error.message : "Unknown error",
        paymentRequired: false,
        paymentDetails: null,
        loading: false,
      }
    }
  }

  return {
    callPremiumEndpoint,
    callWithPayment,
    loading,
  }
}
