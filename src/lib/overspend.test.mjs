import test from 'node:test';
import assert from 'node:assert/strict';
import { accountFreeBalance, adjustAllocationsForExtraChange, allocationsForExpense, dataWithoutExpenseMapping, expenseAvailableBalance, goalAllocationPortions, linkedGoalSummary, createOverspendSplitSnapshot, overspendSplitDisplay, simulateOverspend, validateAllocations } from './overspend.ts';
import { allocatedByAccount, goalAllocations } from './moneySelectors.ts';

const data = {
  accounts: [
    { id:'bank', name:'Bank', openingBalance:30000, openingBalanceDate:'2026-12-01', isActive:true },
    { id:'wallet', name:'Wallet', openingBalance:5000, openingBalanceDate:'2026-12-01', isActive:true },
  ],
  income:[], expenses:[], savings:[{id:'goal',name:'Travel',target:20000,current:20000,date:'2027-01-01',notes:'',kept_account_id:'bank'}],
  investments:[], investmentTransactions:[], investmentAssetDetails:[], investmentAssetEvents:[],
  savingsTransactions:[], budgets:[], transfers:[], lendBorrowEntries:[], lendBorrowPayments:[],
};
test('free balance excludes goal allocation inside account', () => {
  assert.equal(accountFreeBalance(data,'bank'),10000);
  assert.equal(expenseAvailableBalance(data,'bank','2026-12-27'),10000);
});
test('pre-opening expense is old history', () => {
  assert.equal(expenseAvailableBalance(data,'bank','2026-11-30'),Number.POSITIVE_INFINITY);
});
test('allocations must exactly map extra', () => {
  assert.equal(validateAllocations([{kind:'account',amount:2000,accountId:'wallet'}],2000),null);
  assert.match(validateAllocations([{kind:'borrowed',amount:1000}],2000),/exactly/);
});
test('linked records rebuild mapping', () => {
  const linked={...data,transfers:[{id:'t',from_account_id:'wallet',to_account_id:'bank',amount:2000,date:'2026-12-27',notes:'Extra [xpenzy-overspend:e1]'}]};
  assert.deepEqual(allocationsForExpense(linked,'e1'),[{kind:'account',amount:2000,accountId:'wallet'}]);
});
test('exact free balance needs no mapping; split sources sum exactly', () => {
  assert.equal(Math.max(0, 10000 - expenseAvailableBalance(data,'bank','2026-12-27')), 0);
  assert.equal(validateAllocations([
    {kind:'account',amount:1200,accountId:'wallet'},
    {kind:'borrowed',amount:800,personName:'Friend'},
  ],2000),null);
});
test('goal kept in another account does not reduce this account free balance', () => {
  const other={...data,savings:[{...data.savings[0],kept_account_id:'wallet'}]};
  assert.equal(accountFreeBalance(other,'bank'),30000);
  assert.equal(accountFreeBalance(other,'wallet'),-15000);
});

const walletData = (goal) => ({
  accounts:[
    {id:'wallet',name:'Wallet',openingBalance:1000,openingBalanceDate:'2026-12-01',isActive:true},
    {id:'bank',name:'Bank',openingBalance:5000,openingBalanceDate:'2026-12-01',isActive:true},
  ],
  income:[],expenses:[],savings:[goal],investments:[{id:'inv',name:'Fund',invested:4000,current:5000}],
  investmentTransactions:[],investmentAssetDetails:[],investmentAssetEvents:[],savingsTransactions:[],
  budgets:[],transfers:[],lendBorrowEntries:[],lendBorrowPayments:[],
});
test('other-account goal: Wallet 1000 expense 1500 extra 500 ends Wallet 0, Bank -500, goal -500', () => {
  const d=walletData({id:'g',name:'Emergency Fund',target:10000,current:5000,kept_account_id:'bank'});
  const r=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'savings_goal',amount:500,goalId:'g'}]);
  assert.equal(r.balances.get('wallet'),0);
  assert.equal(r.balances.get('bank'),4500);
  assert.equal(r.goals.get('g'),4500);
  assert.equal(r.balances.get('wallet')+r.balances.get('bank'),4500); // total fell 1500 once
});
test('same-account goal: balance includes goal, free part only from free money', () => {
  const d=walletData({id:'g',name:'Emergency Fund',target:10000,current:500,kept_account_id:'wallet'});
  d.accounts[0].openingBalance=1500; // 1000 free + 500 goal inside
  assert.equal(accountFreeBalance(d,'wallet'),1000);
  const r=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'savings_goal',amount:500,goalId:'g'}]);
  assert.equal(r.balances.get('wallet'),0);
  assert.equal(r.goals.get('g'),0);
});
test('legacy goal kept inferred from history transfers; unknown kept is unresolved', () => {
  const goal={id:'g',name:'Emergency Fund',target:10000,current:5000,kept_account_id:null};
  const inferred=walletData(goal);
  inferred.savingsTransactions=[{id:'s1',savings_goal_id:'g',amount:5000,date:'2026-12-02',destination_account_id:'bank',account_id:'bank'}];
  assert.equal(goalAllocationPortions(inferred,{kind:'savings_goal',amount:500,goalId:'g'},'wallet').unresolved,0);
  assert.equal(simulateOverspend(inferred,{amount:1500,accountId:'wallet'},[{kind:'savings_goal',amount:500,goalId:'g'}]).balances.get('wallet'),0);
  const unknown=walletData(goal);
  assert.equal(goalAllocationPortions(unknown,{kind:'savings_goal',amount:500,goalId:'g'},'wallet').unresolved,500);
  assert.equal(goalAllocationPortions(unknown,{kind:'savings_goal',amount:500,goalId:'g',keptAccountId:'bank'},'wallet').unresolved,0);
});
test('account, card, borrowed, investment credit paid account extra once', () => {
  const d=walletData({id:'g',name:'Emergency Fund',target:10000,current:5000,kept_account_id:'bank'});
  let r=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'account',amount:500,accountId:'bank'}]);
  assert.deepEqual([r.balances.get('wallet'),r.balances.get('bank')],[0,4500]);
  r=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'credit_card',amount:500,personName:'Card'}]);
  assert.deepEqual([r.balances.get('wallet'),r.balances.get('bank'),r.toPay],[0,5000,500]);
  r=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'borrowed',amount:500,personName:'Friend'}]);
  assert.deepEqual([r.balances.get('wallet'),r.toPay],[0,500]);
  r=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'investment',amount:500,investmentId:'inv'}]);
  assert.deepEqual([r.balances.get('wallet'),r.investments.get('inv')],[0,4500]);
});
test('goal transfer does not rebuild as second account allocation', () => {
  const d=walletData({id:'g',name:'Emergency Fund',target:10000,current:4500,kept_account_id:'bank'});
  d.transfers=[{id:'t1',from_account_id:'bank',to_account_id:'wallet',amount:500,date:'2026-12-28',notes:'Goal money for expense [xpenzy-overspend:e1]'}];
  d.savingsTransactions=[{id:'s1',savings_goal_id:'g',amount:-500,date:'2026-12-28',notes:'Extra [xpenzy-overspend:e1]',account_transfer_id:'t1'}];
  assert.deepEqual(allocationsForExpense(d,'e1'),[{kind:'savings_goal',amount:500,goalId:'g'}]);
});

test('partially assigned goal: extra deduction reduces kept-account allocation first, edit/delete restore', () => {
  // Emergency Fund ₹10,000, only ₹5,000 assigned/kept in ICICI
  // (₹5,000 unassigned); another goal ₹2,000 in ICICI.
  // ICICI balance ₹7,208, allocated ₹7,000, free ₹208.
  const d = {
    accounts:[
      {id:'wallet',name:'Wallet',openingBalance:1000,openingBalanceDate:'2026-12-01',isActive:true},
      {id:'icici',name:'ICICI',openingBalance:7208,openingBalanceDate:'2026-12-01',isActive:true},
    ],
    income:[],expenses:[],
    savings:[
      {id:'emg',name:'Emergency Fund',target:20000,current:10000,kept_account_id:'icici'},
      {id:'other',name:'Other',target:2000,current:2000,kept_account_id:'icici'},
    ],
    investments:[],investmentTransactions:[],investmentAssetDetails:[],investmentAssetEvents:[],
    savingsTransactions:[
      {id:'a1',savings_goal_id:'emg',amount:5000,date:'2026-12-02',destination_account_id:'icici',account_id:'icici'},
      {id:'a2',savings_goal_id:'other',amount:2000,date:'2026-12-02',destination_account_id:'icici',account_id:'icici'},
    ],
    budgets:[],transfers:[],lendBorrowEntries:[],lendBorrowPayments:[],
  };
  assert.equal(allocatedByAccount(d).get('icici'),7000);
  assert.equal(accountFreeBalance(d,'icici'),208);
  const before=goalAllocations(d).find(a=>a.goalId==='emg');
  assert.equal(before.byAccount.get('icici'),5000);
  assert.equal(before.unmapped,5000);
  // Wallet ₹1,000 expense ₹1,500, extra ₹500 from Emergency Fund.
  assert.deepEqual(goalAllocationPortions(d,{kind:'savings_goal',amount:500,goalId:'emg'},'wallet'),
    {portions:[{accountId:'icici',amount:500}],unresolved:0});
  const sim=simulateOverspend(d,{amount:1500,accountId:'wallet'},[{kind:'savings_goal',amount:500,goalId:'emg'}]);
  assert.deepEqual([sim.balances.get('wallet'),sim.balances.get('icici'),sim.goals.get('emg')],[0,6708,9500]);
  // Saved records: transfer ICICI->Wallet ₹500 + deduction row
  // from ICICI paid into Wallet (newest first, as loaded).
  const after={...d,
    expenses:[{id:'e1',amount:1500,accountId:'wallet',date:'2026-12-28'}],
    savings:d.savings.map(g=>g.id==='emg'?{...g,current:9500}:g),
    transfers:[{id:'t1',from_account_id:'icici',to_account_id:'wallet',amount:500,date:'2026-12-28',notes:'Goal money for expense [xpenzy-overspend:e1]'}],
    savingsTransactions:[
      {id:'s1',savings_goal_id:'emg',amount:-500,date:'2026-12-28',notes:'Extra [xpenzy-overspend:e1]',account_id:'wallet',from_account_id:'icici',destination_account_id:'wallet',account_transfer_id:'t1'},
      ...d.savingsTransactions,
    ],
  };
  // ICICI allocation drops ₹7,000 -> ₹6,500; unassigned stays ₹5,000;
  // ICICI free stays ₹208 (balance and allocation both fell ₹500).
  assert.equal(allocatedByAccount(after).get('icici'),6500);
  assert.equal(accountFreeBalance(after,'icici'),208);
  const afterAlloc=goalAllocations(after).find(a=>a.goalId==='emg');
  assert.equal(afterAlloc.byAccount.get('icici'),4500);
  assert.equal(afterAlloc.unmapped,5000);
  assert.deepEqual(allocationsForExpense(after,'e1'),[{kind:'savings_goal',amount:500,goalId:'emg'}]);
  // Edit view (mapping removed) and delete both restore allocation.
  const clean=dataWithoutExpenseMapping(after,'e1');
  assert.equal(clean.savings.find(g=>g.id==='emg').current,10000);
  assert.equal(allocatedByAccount(clean).get('icici'),7000);
  assert.equal(accountFreeBalance(clean,'icici'),208);
});

test('edit display: saved Emergency extra 500 stays 500, summary Wallet 1000 + Goal 500 = 1500', () => {
  const saved=[{kind:'savings_goal',amount:500,goalId:'emg'}];
  // Opening baseline (previousExtra null) must not inflate the saved
  // extra, even if a previous dialog left a stale baseline behind.
  assert.deepEqual(adjustAllocationsForExtraChange(saved,null,500),saved);
  assert.deepEqual(overspendSplitDisplay(1500,1000,saved),{
    extraNeeded:500,paidPart:1000,mappedTotal:500,remaining:0,summaryTotal:1500,
  });
  // Over-mapped display can never claim a false equation.
  assert.deepEqual(overspendSplitDisplay(1500,1000,[{kind:'savings_goal',amount:1000,goalId:'emg'}]),{
    extraNeeded:500,paidPart:1000,mappedTotal:1000,remaining:-500,summaryTotal:2000,
  });
  // After opening, a real amount change still auto-adjusts.
  assert.deepEqual(adjustAllocationsForExtraChange(saved,500,200),
    [{kind:'savings_goal',amount:200,goalId:'emg'}]);
});

test('details linked goal derives Emergency Fund extra from mapping records', () => {
  const d=walletData({id:'emg',name:'Emergency Fund',target:10000,current:9500,kept_account_id:'bank'});
  d.savingsTransactions=[{id:'s1',savings_goal_id:'emg',amount:-500,date:'2026-12-28',notes:'Extra [xpenzy-overspend:e1]',account_transfer_id:'t1'}];
  assert.equal(linkedGoalSummary(d,{id:'e1',goalId:null}),'Emergency Fund · ₹500 extra');
  assert.equal(linkedGoalSummary(d,{id:'other',goalId:'emg'}),'Emergency Fund');
  assert.equal(linkedGoalSummary(d,{id:'other',goalId:null}),'');
});


test('closing split snapshot stays Wallet 1000 + Goal 500 while save refresh shows Wallet 0', () => {
  const allocations=[{kind:'savings_goal',amount:500,goalId:'emg'}];
  const frozen=createOverspendSplitSnapshot({
    amount:1500, availableBalance:1000, allocations,
    accountName:'Personal Wallet', sourceLabels:['Emergency Fund'],
  });
  // Simulate the save/close refresh: paid account now reads empty and
  // the live allocation object is mutated by auto-adjust.
  allocations[0].amount=1500;
  assert.deepEqual(overspendSplitDisplay(1500,0,allocations),{
    extraNeeded:1500,paidPart:0,mappedTotal:1500,remaining:0,summaryTotal:1500,
  });
  assert.equal(frozen.accountName,'Personal Wallet');
  assert.equal(frozen.availableBalance,1000);
  assert.equal(frozen.paidPart,1000);
  assert.equal(frozen.extraNeeded,500);
  assert.deepEqual(frozen.allocations,[{kind:'savings_goal',amount:500,goalId:'emg'}]);
  assert.deepEqual(frozen.sourceLabels,['Emergency Fund']);
  assert.equal(frozen.summaryTotal,1500);
});

test('move goal allocation ICICI 1082 goal 7000 to SBI 25140: savings 24000 unchanged, no minus', () => {
  const d={
    accounts:[
      {id:'icici',name:'ICICI',openingBalance:1082,openingBalanceDate:'2026-12-28',isActive:true},
      {id:'sbi',name:'SBI',openingBalance:25140,openingBalanceDate:'2026-12-28',isActive:true},
    ],
    income:[],expenses:[],
    savings:[
      {id:'g1',name:'Goal A',target:7000,current:7000,kept_account_id:'icici'},
      {id:'g2',name:'Goal B',target:17000,current:17000,kept_account_id:'sbi'},
    ],
    investments:[],investmentTransactions:[],investmentAssetDetails:[],investmentAssetEvents:[],
    savingsTransactions:[
      {id:'m1',savings_goal_id:'g1',amount:-5918,date:'2026-12-28',notes:'Goal allocation moved: ICICI to SBI [xpenzy-goal-allocation-move:x]',account_id:'icici',from_account_id:'icici',destination_account_id:'icici'},
      {id:'m2',savings_goal_id:'g1',amount:5918,date:'2026-12-28',notes:'Goal allocation moved: ICICI to SBI [xpenzy-goal-allocation-move:x]',account_id:'sbi',from_account_id:'icici',destination_account_id:'sbi'},
    ],
    budgets:[],transfers:[],lendBorrowEntries:[],lendBorrowPayments:[],
  };
  assert.equal(d.savings.reduce((s,g)=>s+g.current,0),24000);
  assert.equal(allocatedByAccount(d).get('icici'),1082);
  assert.equal(allocatedByAccount(d).get('sbi'),22918);
  assert.equal(accountFreeBalance(d,'icici'),0);
  assert.equal(accountFreeBalance(d,'sbi'),2222);
  const alloc=goalAllocations(d).find(a=>a.goalId==='g1');
  assert.deepEqual([...alloc.byAccount.entries()].sort(),[['icici',1082],['sbi',5918]]);
});
