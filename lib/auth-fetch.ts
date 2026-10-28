/**
 * fetch() that attaches a Farcaster Quick Auth JWT (Authorization: Bearer) when
 * running inside a Farcaster mini app, via sdk.quickAuth.fetch. Falls back to a
 * plain fetch elsewhere (the server then treats the caller as unauthenticated).
 */
export async function authFetch(sdk: any, url: string, init: RequestInit = {}): Promise<Response> {
  const qa = sdk?.quickAuth
  if (qa && typeof qa.fetch === "function") {
    try {
      return await qa.fetch(url, init)
    } catch (err) {
      console.warn("[authFetch] quickAuth.fetch failed, falling back to fetch:", err)
    }
  }
  return fetch(url, init)
}
