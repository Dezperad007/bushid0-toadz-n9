// Builds the v1 (2M–3M) -> v2 (2.00B–2.10B) FID map for
// supabase/migrations/20261202_wallet_fid_v2.sql.
// Input (stdin): CSV with header "fid,wallet_address" from the dry-run SELECT.
// Output (stdout): INSERT statements for wallet_fid_v2_map.
// Uses the exact formulas in lib/wallet-fid.ts. Reads no env/secrets.
//   node scripts/build-wallet-fid-v2-map.mjs < v1.csv > v2_map.sql
import { readFileSync } from "node:fs"
import { ethers } from "ethers"

function addressHashInt(address) {
  const addressHash = ethers.keccak256(ethers.toUtf8Bytes(address.toLowerCase()))
  return Math.abs(Number.parseInt(addressHash.slice(2, 10), 16))
}
const walletToFidLegacy = (a) => (addressHashInt(a) % 1_000_000) + 2_000_000
const walletToFidV2 = (a) => (addressHashInt(a) % 100_000_000) + 2_000_000_000

const rows = readFileSync(0, "utf8").trim().split(/\r?\n/).slice(1)
const values = []
for (const line of rows) {
  if (!line.trim()) continue
  const [fid, wallet] = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""))
  if (!/^\d+$/.test(fid) || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
    console.error("skipping bad row:", line)
    continue
  }
  const v1 = walletToFidLegacy(wallet)
  const v2 = walletToFidV2(wallet)
  if (v1 !== Number(fid)) {
    console.error("row fid is not the v1 pseudo-FID for this wallet (left alone):", line, "expected", v1)
    continue
  }
  values.push(`(${fid}, ${v2}, '${wallet.toLowerCase()}')`)
}
if (values.length) console.log(`insert into wallet_fid_v2_map (old_fid, new_fid, wallet) values\n  ${values.join(",\n  ")};`)
else console.log("-- nothing to remap")
