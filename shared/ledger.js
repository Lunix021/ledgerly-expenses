export const empty = () => ({ friends: [], entries: [] });
export const balance = (state, id) => state.entries.reduce((sum, e) => sum + (e.shares[id] || 0) * (e.kind === 'Payment' ? -1 : 1), 0);
export function split(amount, people) {
  return Object.fromEntries(people.map((id,i) => [id, Math.floor(amount/people.length) + Number(i < amount % people.length)]));
}
export function sample() {
  const friends = ['Aarav Sharma','Priya Patel','Rohan Mehta','Ananya Singh'].map((name,i)=>({id:'f'+i,name,color:i}));
  const entries = [];
  function add(title,category,days,kind,shares) {
    const dt=new Date(); dt.setDate(dt.getDate()-days);
    const date=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-');
    entries.push({id:'e'+entries.length,title,category,date,kind,shares,total:Object.values(shares).reduce((a,b)=>a+b,0),note:''});
  }
  add('Dinner at Social','Food & drinks',0,'Expense',{f0:80000,f1:80000,me:80000});
  add('Weekend cab ride','Transport',1,'Expense',{f2:45000,me:45000});
  add('UPI repayment','Payment',2,'Payment',{f0:50000});
  add('Coffee at Third Wave','Food & drinks',3,'Expense',{f3:32000,me:32000});
  add('Movie night','Entertainment',4,'Expense',{f0:95000,f2:95000,me:95000});
  add('Groceries for game night','Shopping',5,'Expense',{f1:60000,f3:60000,me:60000});
  return {friends,entries};
}
