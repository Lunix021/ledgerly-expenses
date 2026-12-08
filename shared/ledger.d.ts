/** Stored currency amounts are integer paise. */
export interface Friend {
  id: string;
  name: string;
  color: number;
}

export interface Entry {
  id: string;
  title: string;
  date: string;
  kind: 'Expense' | 'Payment';
  category: string;
  shares: Record<string, number>;
  total: number;
  note: string;
}

export interface Ledger {
  friends: Friend[];
  entries: Entry[];
}

export function empty(): Ledger;
export function balance(state: Ledger, id: string): number;
export function split(amount: number, people: string[]): Record<string, number>;
