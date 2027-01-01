import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpenseTextStatement, localIsoDate, mapAiExpenseCategory, extractSavedAiEntries, isSavedLocationQuestion, answerSavedAiEntries } from './aiExpenseText.ts';

// 07:52 IST on 28 Dec 2026 (02:22 UTC) — the screenshot scenario.
const now = new Date('2026-12-28T02:22:00Z');

test('Bus ticket spent today uses IST today', () => {
  const draft = parseExpenseTextStatement('Bus ticket 20 spent today', now);
  assert.equal(draft?.amount, 20);
  assert.equal(draft?.date, '2026-12-28');
  assert.equal(draft?.notes, 'Bus Ticket');
});

test('Spent 80 Dinner yesterday is a new expense dated IST yesterday', () => {
  const draft = parseExpenseTextStatement('Spent 80 Dinner yesterday', now);
  assert.equal(draft?.amount, 80);
  assert.equal(draft?.category, 'Food & Groceries › Restaurant');
  assert.equal(draft?.date, '2026-12-27');
  assert.equal(draft?.notes, 'Dinner');
});

test('Where already saved? is not an expense statement', () => {
  assert.equal(parseExpenseTextStatement('Where already saved?', now), null);
});

test('IST date rolls over at IST midnight, not UTC/device midnight', () => {
  // 19:00 UTC = 00:30 IST next day.
  assert.equal(localIsoDate(new Date('2026-12-28T19:00:00Z')), '2026-12-29');
  assert.equal(localIsoDate(new Date('2026-12-28T18:29:00Z')), '2026-12-28');
  assert.equal(localIsoDate(now, -1), '2026-12-27');
});

test('Bus ticket maps to Transport > Bus, never Fuel', () => {
  assert.equal(parseExpenseTextStatement('Bus ticket 20 spent today', now)?.category, 'Transport & Vehicle › Bus');
  assert.equal(mapAiExpenseCategory('Transport', 'Bus ticket 20 spent today'), 'Transport & Vehicle › Bus');
  assert.equal(mapAiExpenseCategory('Travel', 'bus ticket'), 'Transport & Vehicle › Bus');
});

test('Dinner and tea map to Restaurant/Tea, never Groceries', () => {
  assert.equal(mapAiExpenseCategory('Food', 'Spent 80 Dinner yesterday'), 'Food & Groceries › Restaurant');
  assert.equal(parseExpenseTextStatement('Tea 15 spent', now)?.category, 'Food & Groceries › Tea');
  assert.equal(mapAiExpenseCategory('Food', 'tea and snacks'), 'Food & Groceries › Tea');
  assert.equal(parseExpenseTextStatement('Zepto groceries 254', now)?.category, 'Food & Groceries › Groceries');
});

test('Spent vegetables 90 maps to Vegetables, never generic Groceries', () => {
  const draft = parseExpenseTextStatement('spent vegetables 90', now);
  assert.equal(draft?.amount, 90);
  assert.equal(draft?.category, 'Food & Groceries › Vegetables');
  assert.equal(mapAiExpenseCategory('Food & Groceries', 'spent vegetables 90'), 'Food & Groceries › Vegetables');
  assert.equal(mapAiExpenseCategory('Groceries', 'spent vegetables 90'), 'Food & Groceries › Vegetables');
  assert.equal(mapAiExpenseCategory('Food & Groceries › Groceries', 'spent vegetables 90'), 'Food & Groceries › Vegetables');
  assert.equal(parseExpenseTextStatement('spent fruits 120', now)?.category, 'Food & Groceries › Fruits');
  assert.equal(parseExpenseTextStatement('milk 30 spent', now)?.category, 'Food & Groceries › Milk');
});


test('Where did you already save bus/dinner entries? lists both saved entries', () => {
  const history = [
    { role: 'user', content: 'Bus ticket 20 spent today' },
    { role: 'assistant', content: 'Review this expense entry below. Nothing has been saved yet; confirm to add it.' },
    { role: 'assistant', content: 'Saved expense (Transport & Vehicle › Bus) of INR 20 on 2026-12-28. Account: Personal Wallet · Cash.' },
    { role: 'user', content: 'Dinner spent 80 yesterday' },
    { role: 'assistant', content: 'Review this expense entry below. Nothing has been saved yet; confirm to add it.' },
    { role: 'assistant', content: 'Saved expense (Food & Groceries › Restaurant) of INR 80 on 2026-12-27. Account: ICICI · ICICI Bank.' },
  ];
  const entries = extractSavedAiEntries(history);
  assert.equal(entries.length, 2);
  assert.equal(isSavedLocationQuestion('Where did you already save bus/dinner entries?'), true);
  const answer = answerSavedAiEntries('Where did you already save bus/dinner entries?', entries);
  assert.match(answer, /Bus Ticket/);
  assert.match(answer, /₹20/);
  assert.match(answer, /2026-12-28/);
  assert.match(answer, /Personal Wallet/);
  assert.match(answer, /Dinner/);
  assert.match(answer, /₹80/);
  assert.match(answer, /2026-12-27/);
  assert.match(answer, /ICICI/);
  assert.equal((answer.match(/saved in \*\*Expenses\*\*/g) || []).length, 2);
  assert.doesNotMatch(answer, /haven't saved|have not saved|not saved/i);
});

test('Home Floor Mat maps to Home Decor, never Other & Emergency', () => {
  const draft = parseExpenseTextStatement('spent home floor mat 85', now);
  assert.equal(draft?.amount, 85);
  assert.equal(draft?.category, 'Home & Housing › Home Decor');
  // Server returned the unknown item name as the category (screenshot).
  assert.equal(mapAiExpenseCategory('Home Floor Mat', 'Home Floor Mat'), 'Home & Housing › Home Decor');
  assert.equal(mapAiExpenseCategory('Other & Emergency › Home Floor Mat', 'spent home floor mat 85'), 'Home & Housing › Home Decor');
  assert.equal(mapAiExpenseCategory('Other', 'bought rug 499'), 'Home & Housing › Home Decor');
  assert.equal(parseExpenseTextStatement('curtain 600 spent', now)?.category, 'Home & Housing › Home Decor');
  assert.equal(parseExpenseTextStatement('sofa 15000 bought', now)?.category, 'Home & Housing › Furniture');
  assert.equal(parseExpenseTextStatement('detergent 120 spent', now)?.category, 'Home & Housing › Cleaning Supplies');
});

test('Unknown items map to nearest subcategory, never Other', () => {
  const cases = [
    ['spent home cleaning duster 100', 'Home & Housing › Cleaning Supplies'],
    ['spent duster 60', 'Home & Housing › Cleaning Supplies'],
    ['bought harpic 95', 'Home & Housing › Cleaning Supplies'],
    ['spent bucket 250', 'Shopping › Household Items'],
    ['spent plumber 500', 'Home Services & Repairs › Deep Cleaning'],
    ['spent maid 3000', 'Home & Housing › Maid'],
    ['spent haircut 150', 'Personal Care & Beauty › Haircut'],
    ['bought shampoo 199', 'Personal Care & Beauty › Soap/Shampoo'],
    ['bought toothpaste 85', 'Personal Care & Beauty › Soap/Shampoo'],
    ['spent perfume 899', 'Personal Care & Beauty › Perfume'],
    ['bought paracetamol 40', 'Health & Medical › Medicine'],
    ['spent dental 1000', 'Health & Medical › Dental'],
    ['spent blood test 650', 'Health & Medical › Lab Test'],
    ['bought charger 499', 'Shopping › Charger/Cable'],
    ['bought earbuds 1499', 'Shopping › Headphones'],
    ['bought saree 1200', 'Shopping › Clothes'],
    ['bought slippers 299', 'Shopping › Shoes'],
    ['spent chicken 320', 'Food & Groceries › Meat'],
    ['spent fish 400', 'Food & Groceries › Fish'],
    ['bought biscuits 50', 'Food & Groceries › Bakery'],
    ['spent ice cream 120', 'Food & Groceries › Ice Cream'],
    ['paid gas cylinder 950', 'Utilities & Bills › LPG Cylinder'],
    ['paid wifi 799', 'Utilities & Bills › Internet Wi-Fi'],
    ['spent parking 50', 'Transport & Vehicle › Parking'],
    ['bought helmet 1100', 'Transport & Vehicle › Helmet'],
    ['spent bike service 1800', 'Transport & Vehicle › Bike Service'],
    ['bought notebook 70', 'Education & Learning › Stationery'],
    ['bought diaper 399', 'Children & Baby › Diapers'],
    ['bought dog food 650', 'Pets & Animals › Pet Food'],
    ['spent movie ticket 250', 'Entertainment & Fun › Movies'],
    ['paid hotel booking 2500', 'Travel & Stay › Hotel'],
    ['bought flowers 200', 'Festivals, Events & Gifts › Flowers'],
    ['spent temple donation 101', 'Religion & Giving › Temple Donation'],
    ['spent courier 120', 'Work & Career › Courier'],
    ['paid term insurance 12000', 'Insurance & Protection › Term Insurance'],
    ['paid credit card bill 8000', 'Loans, EMI & Credit › Credit Card Bill'],
    ['paid challan 500', 'Taxes, Fees & Government › Challan'],
    ['bought protein 1999', 'Fitness & Sports › Protein/Supplements'],
  ];
  for (const [text, category] of cases) {
    assert.equal(parseExpenseTextStatement(text, now)?.category, category, text);
    // Server returning item name / Other bucket must not hide it.
    assert.equal(mapAiExpenseCategory('Other & Emergency › ' + text, text), category, text);
  }
  // Truly unknown stays custom/Other, not forced into a wrong bucket.
  assert.equal(parseExpenseTextStatement('spent zqxwobble 100', now)?.category, 'Zqxwobble');
});
