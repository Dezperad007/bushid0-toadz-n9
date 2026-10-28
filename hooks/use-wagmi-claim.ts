"use client"

import { useCallback } from "react"
import { useAccount, useConnect, useSendTransaction, useSwitchChain } from "wagmi"
import { base } from "wagmi/chains"

/**
 * Base App migrated off the Farcaster Mini App SDK to the standard wagmi/viem
 * stack (Coinbase Smart Wallet). This hook sends the claim fee transaction
 * through wagmi so it works correctly inside the Base App, where
 * `sdk.wallet.getEthereumProvider()` is no longer the supported path.
 *
 * Returns `sendClaimFeeViaWagmi(to, valueWei)` which ensures the wallet is
 * connected via the Coinbase connector, switches to Base mainnet, sends the
 * transaction, and resolves with the tx hash.
 */
export function useWagmiClaim() {
  const { isConnected, address, chainId } = useAccount()
  const { connectAsync, connectors } = useConnect()
  const { sendTransactionAsync } = useSendTransaction()
  const { switchChainAsync } = useSwitchChain()

  const sendClaimFeeViaWagmi = useCallback(
    async (to: string, valueWei: bigint): Promise<string> => {
      // 1. Ensure a wallet is connected through wagmi. In the Base App the
      //    Coinbase Smart Wallet connector connects without a popup.
      let activeAddress = address
      if (!isConnected || !activeAddress) {
        const coinbaseConnector =
          connectors.find((c) => c.id === "coinbaseWalletSDK") ||
          connectors.find((c) => c.name?.toLowerCase().includes("coinbase")) ||
          connectors[0]

        if (!coinbaseConnector) {
          throw new Error("No wagmi connector available for Base App")
        }

        const result = await connectAsync({ connector: coinbaseConnector })
        activeAddress = result.accounts?.[0]
      }

      if (!activeAddress) {
        throw new Error("Could not resolve a connected wallet address in Base App")
      }

      // 2. Make sure we are on Base mainnet before sending.
      if (chainId !== base.id) {
        try {
          await switchChainAsync({ chainId: base.id })
        } catch {
          // Some smart wallets are already scoped to Base and reject switching;
          // proceed and let the explicit chainId on the tx enforce the network.
        }
      }

      // 3. Send the fee. value is a bigint (wei) from ethers.parseEther.
      //
      // CRITICAL: pass an explicit gas limit, same as the non-wagmi claim path in
      // app/page.tsx. The fee recipient is an EIP-7702 DELEGATED account (verified
      // on-chain: eth_getCode returns an 0xef0100... designator), so receiving ETH
      // executes code and needs more than the bare 21,000 gas for a plain transfer.
      //
      // viem does NOT rescue us here: for `json-rpc` accounts (what every wagmi
      // connector is) sendTransaction skips prepareTransactionRequest/estimateGas
      // and forwards `gas` verbatim to eth_sendTransaction, so omitting it lets the
      // WALLET pick -- and wallets that assume "simple transfer" pick 21,000 without
      // simulating, which reverts out-of-gas on-chain (previously observed as failed
      // fee txs with gas=21000, status=0x0).
      //
      // Unused gas is refunded, so the 100k ceiling costs the user nothing extra.
      const hash = await sendTransactionAsync({
        to: to as `0x${string}`,
        value: valueWei,
        chainId: base.id,
        gas: 100000n,
      })

      return hash
    },
    [isConnected, address, chainId, connectAsync, connectors, sendTransactionAsync, switchChainAsync],
  )

  return { sendClaimFeeViaWagmi }
}
