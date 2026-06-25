// Centralized app URLs.
//
// We intentionally keep TWO distinct base URLs:
//
// 1. DISPLAY_URL — the pretty, branded domain that should appear in everything a
//    user SEES: share text, cast embeds, referral links, Open Graph / Twitter
//    cards, and canonical tags. This is the IDN domain bushidøtoadtracker.world.
//    URLs must use the ASCII (punycode) form so every client resolves them; the
//    "ø" is displayed automatically by browsers/clients (xn--... -> bushidø...).
//
// 2. FRAME_URL — the domain whose Farcaster Mini App manifest (accountAssociation
//    at /.well-known/farcaster.json) is SIGNED. Mini App / Frame launch actions
//    must point here or the app won't launch as a verified mini app. We keep this
//    on toadtracker.vercel.app until the manifest is re-signed for the new domain.
//
// When you re-sign the manifest for bushidøtoadtracker.world, set
// NEXT_PUBLIC_BASE_URL to the new domain (or point both at it) and frames will
// follow automatically.

export const DISPLAY_URL =
  process.env.NEXT_PUBLIC_DISPLAY_URL || "https://xn--bushidtoadtracker-50b.world"

export const FRAME_URL =
  process.env.NEXT_PUBLIC_BASE_URL || "https://toadtracker.vercel.app"
