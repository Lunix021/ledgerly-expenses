export const empty = () => ({ friends: [], entries: [] });
export const balance = (state, id) =>
  state.entries.reduce((sum, e) => sum + (e.shares[id] || 0) * (e.kind === 'Payment' ? -1 : 1), 0);
export function split(amount, people) {
  return Object.fromEntries(
    people.map((id, i) => [
      id,
      Math.floor(amount / people.length) + Number(i < amount % people.length),
    ]),
  );
}
