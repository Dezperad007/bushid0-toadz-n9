import { BASE_TOKENS } from '../lib/base-tokens'
const RPC = process.env.BASE_RPC_URL || 'https://mainnet.base.org'
async function call(to:string,data:string){
  const r=await fetch(RPC,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{to,data},'latest']})})
  const j:any=await r.json(); return j.result
}
function decStr(hex:string|null){ if(!hex||hex==='0x')return null
  const b=Buffer.from(hex.slice(2),'hex'); const len=Number('0x'+b.slice(32,64).toString('hex'))
  return len>0&&len<100? b.slice(64,64+len).toString('utf8') : b.toString('utf8').replace(/\0/g,'').trim() }
let bad=0
for(const [key,t] of Object.entries(BASE_TOKENS)){
  if((t as any).isNative){ console.log(key.padEnd(14),'NATIVE ok'); continue }
  const dec=await call(t.address.toLowerCase(),'0x313ce567')
  const sym=await call(t.address.toLowerCase(),'0x95d89b41')
  const onDec = dec? parseInt(dec,16): null
  const onSym = decStr(sym)
  const decOk = onDec===t.decimals
  const symOk = (onSym||'').toUpperCase().replace(/[^A-Z0-9]/g,'') === t.symbol.toUpperCase().replace(/[^A-Z0-9]/g,'')
  if(onDec===null){ console.log(key.padEnd(14),'!! NO CONTRACT at',t.address); bad++; continue }
  if(!decOk||!symOk){ console.log(key.padEnd(14),`!! MISMATCH onchain(sym=${onSym},dec=${onDec}) vs registry(sym=${t.symbol},dec=${t.decimals})`); bad++ }
  else console.log(key.padEnd(14),`ok  sym=${onSym} dec=${onDec}`)
}
console.log(bad===0? '\nALL ADDRESSES VERIFIED' : `\n${bad} PROBLEM(S) FOUND`)
