import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { db, initDatabase } from './database.js';
import { parseCSV, scanForAnomalies, parseDate } from './importer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Hardcoded resolution policies for testing
const testResolutions = {
  // Row 5 & 6 duplicate Marina Bites
  '6': { action: 'SKIP_ROW' }, 
  
  // Row 7 format "1,200"
  '7': { action: 'CLEAN_NUMBER', override_value: '1200' },
  
  // Row 9 casing "priya"
  '9': { action: 'CORRECT_CASING', override_value: 'Priya' },
  
  // Row 10 precision "899.995"
  '10': { action: 'ROUND_NUMBER', override_value: '900' },
  
  // Row 11 typo "Priya S"
  '11': { action: 'MAP_USER', override_value: 'Priya' },
  
  // Row 13 missing payer - map to Aisha
  '13': { action: 'ASSIGN_PAYER', override_value: 'Aisha' },
  
  // Row 14 settlement as expense
  '14': { action: 'RECLASSIFY_SETTLEMENT' },
  
  // Row 15 Pizza Friday percentage mismatch
  '15': { action: 'PRO_RATE_PERCENTAGES', override_value: 'Aisha 27.27%; Rohan 27.27%; Priya 27.27%; Meera 18.18%' },
  
  // Row 20 USD conversion (Goa villa)
  '20': { action: 'CONVERT_CURRENCY', override_value: '83' },
  
  // Row 21 USD conversion
  '21': { action: 'CONVERT_CURRENCY', override_value: '83' },
  
  // Row 23 Dev's friend Kabir (external member)
  '23': { action: 'RESOLVE_EXTERNAL_MEMBER', override_value: 'ABSORB_BY_PAYER' }, // Dev absorbs Kabir's share
  
  // Row 24 & 25 Conflicting Thalassa Dinner - Keep Rohan's (2450) and skip Aisha's (2400)
  '24': { action: 'CHOOSE_WINNING_ROW', winning_row: '25' },
  '25': { action: 'CHOOSE_WINNING_ROW', winning_row: '25' },
  
  // Row 26 negative refund
  '26': { action: 'TREAT_AS_REFUND' },
  
  // Row 27 rohan trailing space
  '27': { action: 'TRIM_NAME', override_value: 'Rohan' },
  
  // Row 28 missing currency - default to INR
  '28': { action: 'DEFAULT_INR' },
  
  // Row 31 zero amount
  '31': { action: 'SKIP_ROW' },
  
  // Row 32 percentage mismatch sum 110%
  '32': { action: 'PRO_RATE_PERCENTAGES', override_value: 'Aisha 27.27%; Rohan 27.27%; Priya 27.27%; Meera 18.18%' },
  
  // Row 36 Meera inactive in April split - exclude Meera
  '36': { action: 'EXCLUDE_INACTIVE_MEMBER', override_value: 'Meera' },
  
  // Row 38 Sam deposit share to Aisha - reclassify as settlement
  '38': { action: 'RECLASSIFY_SETTLEMENT' }
};

async function runVerification() {
  console.log('--- STARTING BALANCE VERIFICATION ---');
  
  // 1. Reset and init DB
  await initDatabase();
  
  // 2. Load CSV
  const csvPath = path.join(__dirname, '..', 'expenses_export.csv');
  if (!fs.existsSync(csvPath)) {
    console.error(`CSV file not found at ${csvPath}`);
    return;
  }
  const csvContent = fs.readFileSync(csvPath, 'utf8');
  
  // 3. Parse CSV
  const rawRows = parseCSV(csvContent);
  console.log(`Parsed ${rawRows.length} rows from CSV.`);
  
  // 4. Scan anomalies
  const anomalies = await scanForAnomalies(rawRows);
  console.log(`Detected ${anomalies.length} anomalies in CSV data.`);
  
  // 5. Build resolutions object
  const resolutions = {
    rows: rawRows,
    ...testResolutions
  };
  
  // 6. Simulate commit
  // Call internal commit logic directly
  const dbUsers = await db.all('SELECT id, username, display_name FROM users');
  const userMap = {};
  dbUsers.forEach(u => {
    userMap[u.username.toLowerCase()] = u.id;
    userMap[u.display_name.toLowerCase()] = u.id;
  });

  const getUserId = (name) => {
    if (!name) return null;
    const clean = name.trim().toLowerCase();
    return userMap[clean] || null;
  };

  const cleanAmount = (rawAmount) => {
    if (rawAmount === undefined || rawAmount === null || rawAmount === '') return 0;
    const cleaned = rawAmount.toString().replace(/[\",\s]/g, '');
    return parseFloat(cleaned);
  };

  function calculateSplits(amountCents, splitType, members, splitDetails) {
    const count = members.length;
    if (count === 0) return [];
    const splits = [];
    if (splitType === 'equal') {
      const share = Math.floor(amountCents / count);
      let remainder = amountCents - (share * count);
      members.forEach((m, idx) => {
        const userShare = share + (idx < remainder ? 1 : 0);
        splits.push({ user_id: m.id, amount_cents: userShare, split_value: 1 });
      });
    } else if (splitType === 'percentage') {
      const detailsMap = {};
      if (typeof splitDetails === 'string') {
        splitDetails.split(';').forEach(p => {
          const match = p.match(/(.+)\s+(\d+(?:\.\d+)?)%/);
          if (match) detailsMap[match[1].trim().toLowerCase()] = parseFloat(match[2]);
        });
      }
      let distributed = 0;
      members.forEach((m, idx) => {
        const pct = detailsMap[m.username.toLowerCase()] || 0;
        let share = 0;
        if (idx === count - 1) {
          share = amountCents - distributed;
        } else {
          share = Math.round(amountCents * (pct / 100));
          distributed += share;
        }
        splits.push({ user_id: m.id, amount_cents: share, split_value: pct });
      });
    } else if (splitType === 'share') {
      const detailsMap = {};
      if (typeof splitDetails === 'string') {
        splitDetails.split(';').forEach(p => {
          const parts = p.trim().split(/\s+/);
          if (parts.length >= 2) detailsMap[parts[0].toLowerCase()] = parseFloat(parts[1]);
        });
      }
      let totalShares = 0;
      members.forEach(m => {
        totalShares += (detailsMap[m.username.toLowerCase()] || 0);
      });
      if (totalShares === 0) totalShares = count;
      let distributed = 0;
      members.forEach((m, idx) => {
        const shares = detailsMap[m.username.toLowerCase()] || 0;
        let share = 0;
        if (idx === count - 1) {
          share = amountCents - distributed;
        } else {
          share = Math.round(amountCents * (shares / totalShares));
          distributed += share;
        }
        splits.push({ user_id: m.id, amount_cents: share, split_value: shares });
      });
    } else if (splitType === 'unequal') {
      const detailsMap = {};
      if (typeof splitDetails === 'string') {
        splitDetails.split(';').forEach(p => {
          const parts = p.trim().split(/\s+/);
          if (parts.length >= 2) detailsMap[parts[0].toLowerCase()] = Math.round(parseFloat(parts[1]) * 100);
        });
      }
      members.forEach(m => {
        const cents = detailsMap[m.username.toLowerCase()] || 0;
        splits.push({ user_id: m.id, amount_cents: cents, split_value: cents / 100 });
      });
    }
    return splits;
  }

  for (const row of rawRows) {
    const rowNum = row._rowNumber;
    const res = resolutions[rowNum] || {};

    if (res.action === 'SKIP_ROW' || row.amount == 0) continue;
    if (res.action === 'CHOOSE_WINNING_ROW' && res.winning_row && parseInt(res.winning_row) !== rowNum) continue;

    let finalDate = parseDate(row.date) || row.date;
    if (res.action === 'RESOLVE_AMBIGUOUS_DATE' && res.override_value) finalDate = res.override_value;

    let payerName = row.paid_by;
    if (res.action === 'MAP_USER' && res.override_value) payerName = res.override_value;
    else if (res.action === 'TRIM_NAME' && res.override_value) payerName = res.override_value;
    else if (res.action === 'CORRECT_CASING' && res.override_value) payerName = res.override_value;
    else if (res.action === 'ASSIGN_PAYER' && res.override_value) payerName = res.override_value;

    const payerId = getUserId(payerName);
    if (!payerId) {
      console.warn(`Row ${rowNum}: Payer ${payerName} could not be resolved! Skipping.`);
      continue;
    }

    let finalAmount = cleanAmount(row.amount);
    if (res.action === 'CLEAN_NUMBER' && res.override_value !== undefined) finalAmount = parseFloat(res.override_value);
    else if (res.action === 'ROUND_NUMBER' && res.override_value !== undefined) finalAmount = parseFloat(res.override_value);
    else if (res.action === 'TREAT_AS_REFUND') finalAmount = -Math.abs(finalAmount);

    const amountCents = Math.round(finalAmount * 100);

    let finalCurrency = row.currency || 'INR';
    let exchangeRate = finalCurrency.toUpperCase() === 'USD' ? 83.0 : 1.0;

    const isReclassifiedSettlement = (res.action === 'RECLASSIFY_SETTLEMENT') || 
                                     (!row.split_type && row.description.toLowerCase().includes('paid') && row.description.toLowerCase().includes('back'));

    if (isReclassifiedSettlement) {
      const payeeName = row.split_with;
      const payeeId = getUserId(payeeName);
      if (payeeId) {
        await db.run(`
          INSERT INTO settlements (group_id, payer_id, payee_id, amount_cents, currency, exchange_rate, settlement_date, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [1, payerId, payeeId, Math.abs(amountCents), finalCurrency, exchangeRate, finalDate, row.notes || 'Settlement imported']);
      }
      continue;
    }

    let finalSplitType = row.split_type || 'equal';
    let splitDetails = row.split_details;
    if (res.action === 'PRO_RATE_PERCENTAGES' && res.override_value) splitDetails = res.override_value;

    let splitWithNames = row.split_with.split(';').map(n => n.trim());
    if (res.action === 'EXCLUDE_INACTIVE_MEMBER' && res.override_value) {
      const toExclude = res.override_value.split(';');
      splitWithNames = splitWithNames.filter(n => !toExclude.includes(n));
    }

    // Dev's friend Kabir
    if (res.action === 'RESOLVE_EXTERNAL_MEMBER' && res.override_value === 'ABSORB_BY_PAYER') {
      splitWithNames = splitWithNames.filter(n => n !== "Dev's friend Kabir");
    }

    const activeSplitMembers = [];
    for (const name of splitWithNames) {
      const uid = getUserId(name);
      if (uid) activeSplitMembers.push({ id: uid, username: name });
    }

    const expResult = await db.run(`
      INSERT INTO expenses (group_id, paid_by_user_id, description, amount_cents, currency, exchange_rate, split_type, expense_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [1, payerId, row.description, amountCents, finalCurrency, exchangeRate, finalSplitType, finalDate, row.notes]);
    
    const expenseId = expResult.lastID;
    const splits = calculateSplits(amountCents, finalSplitType, activeSplitMembers, splitDetails);

    for (const s of splits) {
      await db.run(`
        INSERT INTO expense_splits (expense_id, user_id, amount_cents, split_value)
        VALUES (?, ?, ?, ?)
      `, [expenseId, s.user_id, s.amount_cents, s.split_value]);
    }
  }

  console.log('CSV import simulation complete. Calculating balances...');
  
  // 7. Calculate Balances
  const netBalances = {};
  const users = await db.all('SELECT id, username, display_name FROM users');
  users.forEach(u => { netBalances[u.id] = 0; });

  const expenses = await db.all('SELECT * FROM expenses WHERE group_id = 1');
  for (const exp of expenses) {
    const payerId = exp.paid_by_user_id;
    const splits = await db.all('SELECT * FROM expense_splits WHERE expense_id = ?', [exp.id]);
    const amtInr = exp.amount_cents * exp.exchange_rate;
    
    netBalances[payerId] += amtInr;
    splits.forEach(s => {
      netBalances[s.user_id] -= s.amount_cents * exp.exchange_rate;
    });
  }

  const settlements = await db.all('SELECT * FROM settlements WHERE group_id = 1');
  settlements.forEach(s => {
    const payerId = s.payer_id;
    const payeeId = s.payee_id;
    const amtInr = s.amount_cents * s.exchange_rate;
    netBalances[payerId] += amtInr;
    netBalances[payeeId] -= amtInr;
  });

  // Calculate peer-to-peer minimal payments
  const creditors = [];
  const debtors = [];
  users.forEach(u => {
    const bal = Math.round(netBalances[u.id]);
    if (bal > 0) creditors.push({ name: u.display_name, balance: bal });
    else if (bal < 0) debtors.push({ name: u.display_name, balance: bal });
  });

  creditors.sort((a, b) => b.balance - a.balance);
  debtors.sort((a, b) => a.balance - b.balance);

  const finalSettlements = [];
  let cIdx = 0, dIdx = 0;
  while (cIdx < creditors.length && dIdx < debtors.length) {
    const creditor = creditors[cIdx];
    const debtor = debtors[dIdx];
    const settled = Math.min(Math.abs(debtor.balance), creditor.balance);
    finalSettlements.push({
      from: debtor.name,
      to: creditor.name,
      amount: settled / 100
    });
    debtor.balance += settled;
    creditor.balance -= settled;
    if (Math.abs(debtor.balance) < 1) dIdx++;
    if (creditor.balance < 1) cIdx++;
  }

  console.log('\n--- VERIFIED NET BALANCES ---');
  users.forEach(u => {
    console.log(`${u.display_name}: ${Math.round(netBalances[u.id]) / 100} INR`);
  });

  console.log('\n--- PEER-TO-PEER REPAYMENTS ---');
  finalSettlements.forEach(s => {
    console.log(`${s.from} pays ${s.to} -> ₹${s.amount.toLocaleString('en-IN')}`);
  });

  console.log('\nConservation of balances check (should be 0):', 
    users.reduce((sum, u) => sum + Math.round(netBalances[u.id]), 0) / 100, 'INR'
  );
  console.log('--- VERIFICATION COMPLETE ---');
}

runVerification();
