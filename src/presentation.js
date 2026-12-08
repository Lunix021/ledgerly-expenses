export const money = (n) => '₹' + (n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const formatDate = (date, opts = { day: 'numeric', month: 'short' }) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-GB', opts);
export const categories = [
  'Food & drinks',
  'Transport',
  'Entertainment',
  'Shopping',
  'Loan',
  'Other',
];
