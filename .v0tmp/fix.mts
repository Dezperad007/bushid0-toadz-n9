const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
const RPCS=[process.env.BASE_RPC_URL!,process.env.BASE_RPC_URL_2!,'https://mainnet.base.org']
async function code(a:string){
  for(const u of RPCS){ for(let i=0;i<3;i++){
    try{ const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getCode',params:[a.toLowerCase(),'latest']})})
      if(r.ok){ const j:any=await r.json(); if(j.result!==undefined) return j.result }
    }catch{} await sleep(300) } }
  return null
}
const suspects={DAI:'0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb',PATIENCE:'0x6D96f18F00B815B2109A3766E79F6A7aD7785624',
TOSHI:'0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4',WELL:'0xA88594D404727625A9437C3f886C7643872296AE',
VIRTUAL:'0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b',KEYCAT:'0x9a26F5433671751C3276a065f57e5a02D2817773'}
for(const [k,a] of Object.entries(suspects)){
  const c=await code(a)
  const hasCode = c && c!=='0x'
  const r=await fetch(`https://api.dexscreener.com/latest/dex/tokens/${a.toLowerCase()}`); const j:any=await r.json()
  const ps=(j.pairs||[]).filter((p:any)=>p.chainId==='base')
  console.log(k.padEnd(9), 'onchainCode=',hasCode?'YES':'NO ', '| dexscreener=', ps.length? `${ps[0].baseToken.symbol} liq=$${ps[0].liquidity?.usd}`:'none')
  await sleep(150)
}
// find correct addresses via search
console.log('\n--- searching correct addresses ---')
for(const q of ['KEYCAT','Moonwell WELL','Virtuals Protocol','TOSHI','DAI']){
  const r=await fetch(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`); const j:any=await r.json()
  const ps=(j.pairs||[]).filter((p:any)=>p.chainId==='base').sort((a:any,b:any)=>(b.liquidity?.usd??0)-(a.liquidity?.usd??0))
  console.log(q.padEnd(20), ps.length? `${ps[0].baseToken.symbol} ${ps[0].baseToken.address} liq=$${ps[0].liquidity?.usd}`:'NOT FOUND')
  await sleep(150)
}
