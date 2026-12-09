export async function onRequestGet({request}: {request:Request}) {
    const account = new URL(request.url).searchParams.get('account') || ''
    if (!/^0x[0-9a-f]{40}$/i.test(account)) return new Response(null,{status:400})
    const upstream = await fetch('https://begbet.fun/api/v1/portfolio?account='+account,{signal:AbortSignal.timeout(8000)})
    if (!upstream.ok) return new Response(null,{status:503})
    const result = await upstream.json() as {chainId:number,data:{draws:{listing_id:string}[],listings:{listing_id:string}[]}}
    if(result.chainId!==56) return new Response(null,{status:502})
    const ids = [...new Set([...result.data.draws,...result.data.listings].map(row=>String(row.listing_id)).filter(id=>/^[1-9]\d{0,76}$/.test(id)))]
    return Response.json(ids,{headers:{'Cache-Control':'no-store'}})
}
