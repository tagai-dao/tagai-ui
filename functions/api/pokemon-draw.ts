type Context = {request: Request; env: {ASSETS: Fetcher}}

// Keep wallet storage on its issuing origin. The API path also bypasses the
// navigation fallback in service workers installed by earlier TagAI versions.
export async function onRequestGet({request, env}: Context) {
    const page = await env.ASSETS.fetch(new URL('/pokemon-draw', request.url))
    const headers = new Headers(page.headers)
    headers.set('Cache-Control', 'no-store')
    headers.set('Referrer-Policy', 'no-referrer')
    headers.set('Content-Security-Policy', "frame-ancestors https://pokemon.tagai.fun 'self'; base-uri 'none'")
    return new Response(page.body, {status:page.status, headers})
}
