type Context = { request: Request; env: { ASSETS: Fetcher } }

// The .html entry bypasses older installed service workers' cached SPA shell.
export async function onRequestGet({ request, env }: Context): Promise<Response> {
  const shell = await env.ASSETS.fetch(new URL('/index.html', request.url))
  const response = new HTMLRewriter().on('head', {
    element(head) {
      head.prepend("<script>history.replaceState(null,'','/bsc/pokemon/nft-checkout'+location.search+location.hash)</script>", { html: true })
    },
  }).transform(shell)
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}
