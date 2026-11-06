export const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() ?? ""
export const walletConnectProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim() ?? ""

export const isPrivyEnabled = privyAppId.length > 0
