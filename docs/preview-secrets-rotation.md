# Preview secret removal and payout-key rotation

These steps are prepared only. Do **not** run them as part of the
`audit-fixes-2026-12-02` work. Do not change Vercel env, do not move funds,
and do not print secret values.

Project: `prj_tMF4aHiuxETcZhfQATiKt7WPN5Hd`
Team / scope: `team_d6Gkd259TnmdhgbYVSdrmLyg`
CLI (once approved): `npx vercel env` with `--scope team_d6Gkd259TnmdhgbYVSdrmLyg`

## Why Preview is a problem

Preview deployments are protected, but they still receive a copy of several
production-grade secrets. A Preview URL, a leaked `.env` pull, or a preview
log is enough to sign payouts or use the service role. Production can keep
the keys it needs; Preview should not.

As of the 2026-12-02 audit, these names exist on the Preview target (values
never recorded here):

- `DISTRIBUTION_WALLET_PRIVATE_KEY` (also on Production — separate slot)
- `SUPABASE_SERVICE_ROLE_KEY`
- `ADMIN_SECRET`
- `INTERNAL_SECRET`
- `VAPID_PRIVATE_KEY` (keep on Preview if web-push is tested there)
- `CRON_SECRET` (Preview + Production; needed if preview crons must run)

Unused names noted in the audit (`BASE_NOTIFICATIONS_API_KEY`,
`BASE_NOTIFICATIONS_CDP_KEY_ID`, `BASE_NOTIFICATIONS_CDP_KEY_SECRET`) can
be removed later; they are not payout keys.

## 1. Remove signing and admin secrets from Preview only

Order matters: take the private key off Preview first, then the service
role, then the admin/internal secrets. After each removal, confirm
Production still lists the name.

For each of the four names below, the operator should:

1. `npx vercel env ls --scope team_d6Gkd259TnmdhgbYVSdrmLyg` and confirm
   the name has a **Preview** row *and* a **Production** row (except
   where Production should also lose it — none of these four should lose
   their Production row in this pass).
2. `npx vercel env rm <NAME> preview --scope team_d6Gkd259TnmdhgbYVSdrmLyg --yes`
3. Re-list and confirm Production is untouched.
4. Do **not** redeploy Production. A later Preview deploy will boot
   without the removed keys (expected: payout / admin / internal routes
   on Preview will 503 or skip, which is the point).

Names, in this order:

1. `DISTRIBUTION_WALLET_PRIVATE_KEY`
2. `SUPABASE_SERVICE_ROLE_KEY`
3. `ADMIN_SECRET`
4. `INTERNAL_SECRET`

Notes:

- Preview apps that still call `/api/points-system` in-process need
  `INTERNAL_SECRET` (or `ADMIN_SECRET` / `CRON_SECRET` as the
  `isInternalRequest` fallback). If Preview must keep awarding points,
  either leave `INTERNAL_SECRET` on Preview, or add a Preview-only
  *different* `INTERNAL_SECRET` that is not the production value, then
  remove the shared one. The safe default is: Preview should not share
  the production internal secret.
- `SUPABASE_SERVICE_ROLE_KEY` is required for almost every server route.
  Removing it from Preview will make Preview API routes fail to boot
  (`Missing Supabase environment variables`). That is acceptable if
  Preview is only used for UI review of static pages; if Preview must
  stay functional, give Preview its own non-production Supabase project
  (or a restricted key) instead of the production service role. Do not
  leave the production service-role key on Preview.
- `CRON_SECRET` and `VAPID_PRIVATE_KEY` are left in place unless a
  follow-up pass decides Preview should not run crons or web-push.

## 2. Rotate the payout (distribution) key without touching funds

Goal: a new key that future payouts will sign with, while the old key
still holds any remaining token / ETH inventory until it is swept by a
human, later, in a separate approved step. This rotation does **not**
send tokens, does not call claim or batch-distribution, and does not
change contract allowances.

1. Confirm the current distribution address from a *non-secret* source
   (the public address already used on-chain, or the address derived
   locally by the owner). Do not print or log the private key.
2. Offline, generate a new wallet. Record the new address. Store the new
   private key in a password manager; do not paste it into chat or
   commit it.
3. Fund the **new** address with only enough ETH for gas to be useful
   later. Do **not** transfer the TOBY (or other) inventory yet.
4. In the Vercel dashboard (or `npx vercel env add DISTRIBUTION_WALLET_PRIVATE_KEY production --scope team_d6Gkd259TnmdhgbYVSdrmLyg`),
   replace the Production value with the new key. Leave Preview without
   this key (see section 1).
5. Redeploy Production only when the owner explicitly approves a
   deploy. Until then the running deployment still uses the old key,
   which is what you want if inventory has not moved.
6. After the new key is live, pause or drain in-flight claims if the
   app would otherwise sign from an empty wallet. Update any allowlists
   / recipient checks that hardcode the old distribution address
   (search the repo for the old public address before going live).
7. Only in a later, separately approved operation: move remaining tokens
   and leftover ETH from the old address to the new one, on-chain, with
   a human-reviewed transaction. This document does not include that
   transfer.

Rollback: restore the previous Production env value from the owner's
password manager and redeploy. No chain transaction is required if
inventory never left the old address.

## 3. What this branch does not do

- No `vercel env` commands are executed.
- No wallet is created, imported, or funded here.
- Payout routes and amounts are unchanged.
