import test from 'node:test';
import assert from 'node:assert/strict';
import { accountFreeBalance, allocationsForExpense, expenseAvailableBalance, validateAllocations } from './overspend.ts';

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
