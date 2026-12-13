// DOT/USDT reserves and LP units use four decimals. The cap bounds every
// reserve product below u64::MAX. Round deposits up and withdrawals down.
export function pool(issuer, zero, fields) {
  const account = 'const b = balances.get(input.from) ?? '+zero+';';
  const update = (dot,usdt) => 'balances.set(input.from, '+fields(a=>a.key==='dot'?dot:a.key==='usdt'?usdt:'b.'+a.key)+');';
  const position = 'const lp = positions.get(input.from) ?? { shares: 0n };';
  const header = (name,params)=>`export const ${name} = action({
    auth: wallet(), input: { from: address, ${params} },
    execute(ctx, input) {
      const p = pools.get("${issuer}") ?? { x: 0n, y: 0n, supply: 0n };
      ${account}`;
  const set = (x,y,s)=>`pools.set("${issuer}", { x: ${x}, y: ${y}, supply: ${s} });`;
  return `
const Pool = record({ x: u64, y: u64, supply: u64 });
const Position = record({ shares: u64 });
const pools = stateMap({ schema: "locus/dot-usdt/v1", key: address, value: Pool });
const positions = stateMap({ schema: "locus/lp/v1", key: address, value: Position });
${header('seedPool','')}
      if (input.from === "${issuer}" && p.supply === 0n && b.dot >= 10000000000000n && b.usdt >= 5000000000n) {
        ${update('b.dot - 10000000000000n','b.usdt - 5000000000n')}
        ${set('10000000n','50000000n','10000000n')}
        positions.set(input.from, { shares: 10000000n });
      }
    }
});
${header('addLiquidity','shares: u64, maxDot: u64, maxUsdt: u64')}
      ${position}
      if (p.supply > 0n && input.shares > 0n && input.shares <= 4000000000n - p.supply) {
        const dx = (p.x * input.shares + p.supply - 1n) / p.supply;
        const dy = (p.y * input.shares + p.supply - 1n) / p.supply;
        if (dx <= input.maxDot && dy <= input.maxUsdt && p.x + dx <= 4000000000n && p.y + dy <= 4000000000n && b.dot >= dx * 1000000n && b.usdt >= dy * 100n) {
          ${update('b.dot - dx * 1000000n','b.usdt - dy * 100n')}
          ${set('p.x + dx','p.y + dy','p.supply + input.shares')}
          positions.set(input.from, { shares: lp.shares + input.shares });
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
          ${update('b.dot + dx * 1000000n','b.usdt + dy * 100n')}
          ${set('p.x - dx','p.y - dy','p.supply - input.shares')}
          positions.set(input.from, { shares: lp.shares - input.shares });
        }
      }
    }
});
${header('swap','direction: u64, amount: u64, minimum: u64')}
      if (p.supply > 0n && input.amount > 0n && input.amount <= 4000000000n) {
        const net = input.amount * 997n / 1000n;
        if (input.direction === 0n && p.x + input.amount <= 4000000000n && b.dot >= input.amount * 1000000n) {
          const dy = p.y * net / (p.x + net);
          if (dy > 0n && dy >= input.minimum) {
            ${update('b.dot - input.amount * 1000000n','b.usdt + dy * 100n')}
            ${set('p.x + input.amount','p.y - dy','p.supply')}
          }
        }
        if (input.direction === 1n && p.y + input.amount <= 4000000000n && b.usdt >= input.amount * 100n) {
          const dx = p.x * net / (p.y + net);
          if (dx > 0n && dx >= input.minimum) {
            ${update('b.dot + dx * 1000000n','b.usdt - input.amount * 100n')}
            ${set('p.x - dx','p.y + input.amount','p.supply')}
          }
        }
      }
    }
});
export const getPool = query(pools);
export const getPosition = query(positions);
`;
}
