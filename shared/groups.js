// Positive means the other member owes this account. Only direct debts offset.
export function balances(group, account) {
  const result = Object.fromEntries(group.members.map(m => [m.account, 0]));
  for (const e of group.entries) {
    if (e.recipient) {
      if (e.status !== 'confirmed') continue;
      if (e.recipient === account) result[e.payer] -= e.total;
      if (e.payer === account) result[e.recipient] += e.total;
    } else if (e.payer === account) {
      for (const [id, share] of Object.entries(e.shares)) {
        if (id !== account) result[id] += share;
      }
    } else result[e.payer] -= e.shares[account] || 0;
  }
  return result;
}
