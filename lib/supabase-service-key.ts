/**
 * Service-role key accessor that never throws at module load.
 *
 * Preview deployments intentionally have no SUPABASE_SERVICE_ROLE_KEY (H-1). Several
 * routes build their Supabase client at module scope, and `next build` imports every
 * route while collecting page data, so a missing key used to fail the whole build.
 * When the key is absent we hand createClient an inert placeholder: Supabase rejects
 * it (401), so any request on such a deployment fails closed instead of crashing the
 * build. Production behaviour is unchanged when the key is present.
 */
export const MISSING_SERVICE_ROLE_KEY_PLACEHOLDER = "missing-service-role-key"

export function serviceRoleKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || MISSING_SERVICE_ROLE_KEY_PLACEHOLDER
}

export function hasServiceRoleKey(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
}
