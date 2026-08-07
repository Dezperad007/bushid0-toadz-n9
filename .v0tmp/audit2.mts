import { BASE_TOKENS } from '../lib/base-tokens'
const RPCS=[process.env.BASE_RPC_URL,process.env.BASE_RPC_URL_2,'https://mainnet.base.org'].filter(Boolean) as string[]
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms))
async function call(to:string,data:string):Promise<string|null>{
  for(let attempt=0;attempt<3;attempt++){
    for(const u of RPCS){
      try{
        const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{to,data},'latest']})})
        if(!r.ok){ await sleep(200); continue }
        const j:any=await r.json()
        if(j.result && j.result!=='0x') return j.result
        if(j.result==='0x') return '0x'
      }catch{ await sleep(200) }
    }
    await sleep(400)
  }
  return null
}
function decStr(hex:string|null){ if(!hex||hex==='0x')return null
  const b=Buffer.from(hex.slice(2),'hex'); const len=Number('0x'+b.slice(32,64).toString('hex'))
  return len>0&&len<100? b.slice(64,64+len).toString('utf8') : b.toString('utf8').replace(/\0/g,'').trim() }
const problems:string[]=[]
for(const [key,t] of Object.entries(BASE_TOKENS)){
  if((t as any).isNative){ console.log(key.padEnd(14),'NATIVE ok'); continue }
  const a=t.address.toLowerCase()
  const dec=await call(a,'0x313ce567'); await sleep(120)
  const sym=await call(a,'0x95d89b41'); await sleep(120)
  if(dec===null||dec==='0x'){ console.log(key.padEnd(14),'!! UNREACHABLE/NO CODE',t.address); problems.push(key); continue }
  const onDec=parseInt(dec,16), onSym=decStr(sym)
  const norm=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,'')
  const decOk=onDec===t.decimals
  const symOk=onSym? norm(onSym)===norm(t.symbol) : true
  if(!decOk||!symOk){ console.log(key.padEnd(14),`!! MISMATCH onchain(sym=${onSym},dec=${onDec}) registry(sym=${t.symbol},dec=${t.decimals})`); problems.push(key) }
  else console.log(key.padEnd(14),`ok  sym=${onSym??'(none)'} dec=${onDec}`)
}
console.log(problems.length? `\nPROBLEMS: ${problems.join(', ')}` : '\nALL VERIFIED')
