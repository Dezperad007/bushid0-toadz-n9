import { searchTokens, getTokenInfo, getTrendingTokens } from '../lib/token-data'
import { resolveTradeToken, quoteSwap, validateBalance } from '../lib/swap-service'

console.log("== searchBaseToken('brett') ==")
const s = await searchTokens('brett', 3)
s.forEach(t => console.log(' ', t.symbol.padEnd(10), t.address.slice(0,10), 'liq=$'+t.liquidityUsd, 'risk='+t.riskLevel))

console.log("== searchBaseToken('TOBY') verified-first ==")
const s2 = await searchTokens('TOBY', 3)
s2.forEach(t => console.log(' ', t.symbol.padEnd(10), 'curated='+t.isCurated, 'risk='+t.riskLevel))

console.log("== getTrendingTokens ==")
const tr = await getTrendingTokens(5)
tr.forEach(t => console.log(' ', t.symbol.padEnd(12), 'vol24=$'+t.volume24hUsd))

console.log("== checkTokenSafety(BUSHID0TOADZ7) ==")
const b = await getTokenInfo('0x28736234cb2d7b305ce07157f6bc07daca08f3b7')
console.log('  risk=', b?.riskLevel, 'liq=$'+b?.liquidityUsd, '\n  warnings=', b?.warnings)

console.log("== quoteSwap 0.01 ETH -> TOBY ==")
const q = await quoteSwap({ sellToken:'ETH', buyToken:'TOBY', amount:'0.01' })
if (q.ok) console.log('  out=', q.quote.buy.amount, q.quote.buy.symbol, '| impact=', q.quote.priceImpactPct, '| fee=', q.quote.feeAmount, '| gas=$'+q.quote.gasUsd)
else console.log('  ERR', q.error)

console.log("== quoteSwap by raw address ==")
const q2 = await quoteSwap({ sellToken:'ETH', buyToken:'0x532f27101965dd16442E59d40670FaF5eBB142E4', amount:'0.01' })
console.log(q2.ok ? '  out='+q2.quote.buy.amount+' '+q2.quote.buy.symbol+' warn='+JSON.stringify(q2.quote.warnings) : '  ERR '+q2.error)

console.log("== validateBalance on empty wallet (should fail) ==")
const tok = await resolveTradeToken('ETH')
const v = await validateBalance({ sellToken: tok!, amountRaw: '5000000000000000000', wallet: '0x000000000000000000000000000000000000dEaD' })
console.log(' ', v.ok ? 'PASSED (unexpected)' : 'correctly blocked: '+v.error)
