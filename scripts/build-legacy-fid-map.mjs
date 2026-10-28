// Builds the legacy -> canonical FID map for 20261029_merge_legacy_wallet_fids.sql.
// Input (stdin): CSV with header "fid,wallet_address" exported from the dry-run
// SELECT in that migration. Output (stdout): INSERT statements for legacy_fid_map.
// Uses the exact canonical formula from lib/wallet-fid.ts. Reads no env/secrets.
//   node scripts/build-legacy-fid-map.mjs < legacy.csv > legacy_map.sql
import { readFileSync } from "node:fs"
import { ethers } from "ethers"

const walletToFid = (a) =>
  (Math.abs(Number.parseInt(ethers.keccak256(ethers.toUtf8Bytes(a.toLowerCase())).slice(2, 10), 16)) % 1000000) + 2000000

const rows = readFileSync(0, "utf8").trim().split(/\r?\n/).slice(1)
const values = []
for (const line of rows) {
  const [fid, wallet] = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""))
  if (!/^\d+$/.test(fid) || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
    console.error("skipping bad row:", line)
    continue
  }
  const canon = walletToFid(wallet)
  if (canon !== Number(fid)) values.push(`(${fid}, ${canon}, '${wallet.toLowerCase()}')`)
}
if (values.length) console.log(`insert into legacy_fid_map (old_fid, new_fid, wallet) values\n  ${values.join(",\n  ")};`)
else console.log("-- nothing to remap")
