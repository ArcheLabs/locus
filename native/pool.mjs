// Asset/USDT reserves and LP units use four decimals. The cap bounds every
// reserve product below u64::MAX. Round deposits up and withdrawals down.
export const allocation = {mini:50000, aapl:25, nvda:40, tsla:20};

export function pool(issuer, zero, fields, assets=[]) {
  const extra=Object.entries(allocation).map(([key,units])=>{
    const asset=assets.find(a=>a.key===key);
    return asset && {...asset,units};
  }).filter(Boolean);
  if(assets.length && extra.length!==4) throw Error("Incomplete USDT market catalog");
  const dot=market(issuer,zero,fields,"dot","",6);
  if(!extra.length)return dot;
  const reserve = 5000n * 1000000n * BigInt(extra.length);
  const cost = Object.fromEntries(extra.map(a=>[a.key,BigInt(a.units)*10n**BigInt(a.decimals)]));
  cost.usdt=reserve;
  return dot+extra.map(a=>market(a.assetId,zero,fields,a.key,a.symbol,a.decimals-4)).join("\n")+`
export const seedMarkets = action({
  auth: wallet(), input: { from: address },
  execute(ctx, input) {
    const b = balances.get(input.from) ?? ${zero};
    ${extra.map(a=>`const p${a.symbol} = pools.get("${a.assetId}") ?? { x: 0n, y: 0n, supply: 0n };`).join("\n    ")}
    if (input.from === "${issuer}" && ${extra.map(a=>`p${a.symbol}.supply === 0n`).join(" && ")} &&
        ${Object.entries(cost).map(([k,n])=>`b.${k} >= ${n}n`).join(" && ")}) {
      balances.set(input.from, ${fields(a=>"b."+a.key+(cost[a.key]?" - "+cost[a.key]+"n":""))});
      ${extra.map(a=>`pools.set("${a.assetId}", { x: ${a.units*10000}n, y: 50000000n, supply: 10000000n });
      positions${a.symbol}.set(input.from, { shares: 10000000n });`).join("\n      ")}
    }
  }
});
`;
}

function market(issuer,zero,fields,key,suffix,precision) {
  const scale = (10n**BigInt(precision))+"n";
  const account = 'const b = balances.get(input.from) ?? '+zero+';';
  const update = (dot,usdt) => 'balances.set(input.from, '+fields(a=>a.key===key?dot:a.key==='usdt'?usdt:'b.'+a.key)+');';
  const position = `const lp = positions${suffix}.get(input.from) ?? { shares: 0n };`;
  const header = (name,params)=>`export const ${name}${suffix} = action({
    auth: wallet(), input: { from: address, ${params} },
    execute(ctx, input) {
      const p = pools.get("${issuer}") ?? { x: 0n, y: 0n, supply: 0n };
      ${account}`;
  const set = (x,y,s)=>`pools.set("${issuer}", { x: ${x}, y: ${y}, supply: ${s} });`;
  return `
${suffix?"":`const Pool = record({ x: u64, y: u64, supply: u64 });
const Position = record({ shares: u64 });
const pools = stateMap({ schema: "locus/dot-usdt/v1", key: address, value: Pool });`}
const positions${suffix} = stateMap({ schema: "locus/lp${suffix?"-"+key:""}/v1", key: address, value: Position });
${suffix?'':`${header('seedPool','')}
      if (input.from === "${issuer}" && p.supply === 0n && b.dot >= 10000000000000n && b.usdt >= 5000000000n) {
        ${update('b.dot - 10000000000000n','b.usdt - 5000000000n')}
        ${set('10000000n','50000000n','10000000n')}
        positions.set(input.from, { shares: 10000000n });
      }
    }
});`}
${header('addLiquidity','shares: u64, maxDot: u64, maxUsdt: u64')}
      ${position}
      if (p.supply > 0n && input.shares > 0n && input.shares <= 4000000000n - p.supply) {
        const dx = (p.x * input.shares + p.supply - 1n) / p.supply;
        const dy = (p.y * input.shares + p.supply - 1n) / p.supply;
        if (dx <= input.maxDot && dy <= input.maxUsdt && p.x + dx <= 4000000000n && p.y + dy <= 4000000000n && b.${key} >= dx * ${scale} && b.usdt >= dy * 100n) {
          ${update(`b.${key} - dx * ${scale}`,'b.usdt - dy * 100n')}
          ${set('p.x + dx','p.y + dy','p.supply + input.shares')}
          positions${suffix}.set(input.from, { shares: lp.shares + input.shares });
        }
      }
    }
});
${header('removeLiquidity','shares: u64, minDot: u64, minUsdt: u64')}
      ${position}
      if (input.shares > 0n && input.shares <= lp.shares && input.shares < p.supply) {
        const dx = p.x * input.shares / p.supply;
        const dy = p.y * input.shares / p.supply;
        if (dx > 0n && dy > 0n && dx >= input.minDot && dy >= input.minUsdt) {
          ${update(`b.${key} + dx * ${scale}`,'b.usdt + dy * 100n')}
          ${set('p.x - dx','p.y - dy','p.supply - input.shares')}
          positions${suffix}.set(input.from, { shares: lp.shares - input.shares });
        }
      }
    }
});
${header('swap','direction: u64, amount: u64, minimum: u64')}
      if (p.supply > 0n && input.amount > 0n && input.amount <= 4000000000n) {
        const net = input.amount * 997n / 1000n;
        if (input.direction === 0n && p.x + input.amount <= 4000000000n && b.${key} >= input.amount * ${scale}) {
          const dy = p.y * net / (p.x + net);
          if (dy > 0n && dy >= input.minimum) {
            ${update(`b.${key} - input.amount * ${scale}`,'b.usdt + dy * 100n')}
            ${set('p.x + input.amount','p.y - dy','p.supply')}
          }
        }
        if (input.direction === 1n && p.y + input.amount <= 4000000000n && b.usdt >= input.amount * 100n) {
          const dx = p.x * net / (p.y + net);
          if (dx > 0n && dx >= input.minimum) {
            ${update(`b.${key} + dx * ${scale}`,'b.usdt - input.amount * 100n')}
            ${set('p.x - dx','p.y + input.amount','p.supply')}
          }
        }
      }
    }
});
${suffix?"":"export const getPool = query(pools);"}
export const getPosition${suffix} = query(positions${suffix});
`;
}
