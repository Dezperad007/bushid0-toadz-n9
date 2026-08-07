import { getTrendingTokens, searchTokens } from '../lib/token-data'
console.log('== getTrendingTokens ==')
const tr = await getTrendingTokens(6)
tr.forEach(t=>console.log(' ',t.symbol.padEnd(10),'vol24=$'+Math.round(t.volume24hUsd??0),'liq=$'+Math.round(t.liquidityUsd??0),'pairs='+t.pairCount,'risk='+t.riskLevel))
console.log('== searchTokens KEYCAT (fixed address) ==')
const k = await searchTokens('KEYCAT',2)
k.forEach(t=>console.log(' ',t.symbol.padEnd(10),t.address,'liq=$'+Math.round(t.liquidityUsd??0),'curated='+t.isCurated))
