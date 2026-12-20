// Standalone planning tool. Inputs come from validated integer and cent fields.
export function charityCents(grossCents, percent) {
  return Math.floor(grossCents * percent / 10000) * 100
}

export function estimate(sold, price, percent, split) {
  const gross = sold * Math.round(price * 100)
  const cut = charityCents(gross, percent)
  const net = gross - cut
  const prizes = split.map(weight => Math.floor((net * weight + 50) / 100))
  return {gross, cut, net, prizes, remainder: net - prizes.reduce((a,b) => a+b,0)}
}
