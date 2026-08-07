const urls=[["BASE_RPC_URL",process.env.BASE_RPC_URL],["BASE_RPC_URL_2",process.env.BASE_RPC_URL_2],["public","https://mainnet.base.org"]] as [string,string|undefined][]
for(const [name,u] of urls){
  if(!u){console.log(name,'unset');continue}
  try{
    const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{to:'0xb8d98a102b0079b69ffbc760c8d857a31653e56e',data:'0x313ce567'},'latest']})})
    const txt=await r.text()
    console.log(name,'status',r.status,'->',txt.slice(0,160))
  }catch(e:any){console.log(name,'THREW',e.message)}
}
