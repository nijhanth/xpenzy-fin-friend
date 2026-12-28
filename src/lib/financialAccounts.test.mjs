import test from 'node:test';
import assert from 'node:assert/strict';
import { getAccountBalances, resolveAccountBalanceInput } from './financialAccounts.ts';

const data = () => ({
  accounts: [
    { id:'sbi', name:'SBI', openingBalance:25140, openingBalanceDate:'2026-12-28', isActive:true },
    { id:'icici', name:'ICICI', openingBalance:0, openingBalanceDate:'2026-12-01', isActive:true },
  ],
  income:[], expenses:[], savingsTransactions:[], investmentTransactions:[],
  investmentAssetEvents:[], lendBorrowEntries:[], lendBorrowPayments:[],
  transfers:[
    { id:'t1', from_account_id:'sbi', to_account_id:'icici', amount:3000, date:'2026-12-28' },
    { id:'t2', from_account_id:'sbi', to_account_id:'icici', amount:3000, date:'2026-12-28' },
  ],
});

const withBaseline = (d, openingBalance, openingBalanceDate='2026-12-28') => ({
  ...d,
  accounts:d.accounts.map(a=>a.id==='sbi' ? {...a,openingBalance,openingBalanceDate} : a),
});

test('current balance now: 25140 after today transfers -6000 tracks 25140, entries kept', () => {
  const d=data();
  assert.equal(getAccountBalances(d).get('sbi'),19140); // old behaviour
  const r=resolveAccountBalanceInput(d,'sbi',25140,'2026-12-28','current');
  assert.deepEqual(r,{enteredAmount:25140,entryNet:-6000,openingBalance:31140,trackedBalance:25140});
  assert.equal(getAccountBalances(withBaseline(d,r.openingBalance)).get('sbi'),25140);
  assert.equal(d.transfers.length,2);
});

test('balance before today entries: 25140 then transfers deduct to 19140', () => {
  const r=resolveAccountBalanceInput(data(),'sbi',25140,'2026-12-28','beforeEntries');
  assert.deepEqual(r,{enteredAmount:25140,entryNet:-6000,openingBalance:25140,trackedBalance:19140});
});

test('edit/delete of today transfer reverses from restarted current balance', () => {
  const d=data();
  const {openingBalance}=resolveAccountBalanceInput(d,'sbi',25140,'2026-12-28','current');
  const saved=withBaseline(d,openingBalance);
  const edited={...saved,transfers:saved.transfers.map(t=>t.id==='t1'?{...t,amount:2000}:t)};
  assert.equal(getAccountBalances(edited).get('sbi'),26140);
  const deleted={...saved,transfers:saved.transfers.filter(t=>t.id!=='t1')};
  assert.equal(getAccountBalances(deleted).get('sbi'),28140);
});

test('current-now projected balance drives goal shortfall (800 tracked, 900 kept)', () => {
  const d={...data(),transfers:[]};
  const r=resolveAccountBalanceInput(d,'sbi',800,'2026-12-28','current');
  assert.equal(r.trackedBalance,800);
  assert.equal(Math.max(0,900-r.trackedBalance),100);
});

test('entries before balance date are old history and excluded from entry net', () => {
  const d=data();
  d.transfers.push({id:'old',from_account_id:'sbi',to_account_id:'icici',amount:5000,date:'2026-12-27'});
  d.income.push({id:'i1',accountId:'sbi',amount:1000,date:'2026-12-28'});
  const r=resolveAccountBalanceInput(d,'sbi',25140,'2026-12-28','current');
  assert.equal(r.entryNet,-5000);
  assert.equal(r.openingBalance,30140);
  assert.equal(getAccountBalances(withBaseline(d,r.openingBalance)).get('sbi'),25140);
});
