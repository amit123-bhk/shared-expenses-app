import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { db, initDatabase } from './database.js';
import { parseCSV, scanForAnomalies, parseDate } from './importer.js';

const app = express();
const port = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Set up Multer for file uploads
const upload = multer({ storage: multer.memoryStorage() });

// Initialize database
await initDatabase();

// --- AUTH MOCK ROUTES ---
app.post('/api/auth/login', async (req, res) => {
  const { username } = req.body;
  if (!username) {
    return res.status(400).json({ error: 'Username is required' });
  }
  const normalized = username.trim().toLowerCase();
  const user = await db.get('SELECT * FROM users WHERE username = ?', [normalized]);
  if (!user) {
    return res.status(404).json({ error: 'User not found. Use a seeded user: Aisha, Rohan, Priya, Meera, Sam, Dev' });
  }
  res.json({ id: user.id, username: user.username, display_name: user.display_name });
});

app.get('/api/users', async (req, res) => {
  try {
    const users = await db.all('SELECT id, username, display_name FROM users');
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- GROUP & MEMBER ROUTES ---
app.get('/api/groups', async (req, res) => {
  try {
    const groups = await db.all('SELECT * FROM groups');
    res.json(groups);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/groups/:id/members', async (req, res) => {
  try {
    const members = await db.all(`
      SELECT users.id, users.username, users.display_name, m.joined_at, m.left_at 
      FROM group_memberships m
      JOIN users ON m.user_id = users.id
      WHERE m.group_id = ?
    `, [req.params.id]);
    res.json(members);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update group member dates (joined_at, left_at)
app.post('/api/groups/:id/members/timeline', async (req, res) => {
  const { userId, joinedAt, leftAt } = req.body;
  try {
    await db.run(`
      UPDATE group_memberships 
      SET joined_at = ?, left_at = ?
      WHERE group_id = ? AND user_id = ?
    `, [joinedAt, leftAt || null, req.params.id, userId]);
    res.json({ message: 'Membership timeline updated successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- EXPENSES & SETTLEMENTS ROUTES ---
app.get('/api/expenses', async (req, res) => {
  try {
    const expenses = await db.all(`
      SELECT e.*, u.display_name as paid_by_name
      FROM expenses e
      JOIN users u ON e.paid_by_user_id = u.id
      ORDER BY e.expense_date DESC, e.id DESC
    `);
    
    // Attach splits to each expense
    for (const expense of expenses) {
      const splits = await db.all(`
        SELECT s.*, u.display_name as user_name, u.username as user_username
        FROM expense_splits s
        JOIN users u ON s.user_id = u.id
        WHERE s.expense_id = ?
      `, [expense.id]);
      expense.splits = splits;
    }
    
    res.json(expenses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/settlements', async (req, res) => {
  try {
    const settlements = await db.all(`
      SELECT s.*, 
             u1.display_name as payer_name, 
             u2.display_name as payee_name
      FROM settlements s
      JOIN users u1 ON s.payer_id = u1.id
      JOIN users u2 ON s.payee_id = u2.id
      ORDER BY s.settlement_date DESC, s.id DESC
    `);
    res.json(settlements);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to calculate splits
function calculateSplits(amountCents, splitType, members, splitDetails) {
  const count = members.length;
  if (count === 0) return [];
  
  const splits = [];

  if (splitType === 'equal') {
    const share = Math.floor(amountCents / count);
    let remainder = amountCents - (share * count);
    
    members.forEach((m, idx) => {
      // Add remainder pennies to the first few users to avoid loss of pennies
      const userShare = share + (idx < remainder ? 1 : 0);
      splits.push({ user_id: m.id, amount_cents: userShare, split_value: 1 });
    });
  } else if (splitType === 'unequal') {
    // splitDetails format: "Rohan 700; Priya 400; Meera 400" or equivalent parsed structure
    const detailsMap = {};
    if (typeof splitDetails === 'string') {
      splitDetails.split(';').forEach(p => {
        const parts = p.trim().split(/\s+/);
        if (parts.length >= 2) {
          const name = parts[0].toLowerCase();
          const val = parseFloat(parts[1]);
          detailsMap[name] = Math.round(val * 100); // convert to cents
        }
      });
    } else {
      Object.keys(splitDetails).forEach(k => {
        detailsMap[k.toLowerCase()] = Math.round(splitDetails[k] * 100);
      });
    }

    members.forEach(m => {
      const cents = detailsMap[m.username.toLowerCase()] || 0;
      splits.push({ user_id: m.id, amount_cents: cents, split_value: cents / 100 });
    });
  } else if (splitType === 'percentage') {
    // splitDetails: "Aisha 30%; Rohan 30%; Priya 30%; Meera 10%"
    const detailsMap = {};
    if (typeof splitDetails === 'string') {
      splitDetails.split(';').forEach(p => {
        const match = p.match(/(.+)\s+(\d+(?:\.\d+)?)%/);
        if (match) {
          detailsMap[match[1].trim().toLowerCase()] = parseFloat(match[2]);
        }
      });
    } else {
      Object.keys(splitDetails).forEach(k => {
        detailsMap[k.toLowerCase()] = splitDetails[k];
      });
    }

    let totalPercentage = 0;
    members.forEach(m => {
      totalPercentage += (detailsMap[m.username.toLowerCase()] || 0);
    });

    let distributed = 0;
    members.forEach((m, idx) => {
      const pct = detailsMap[m.username.toLowerCase()] || 0;
      let share = 0;
      if (idx === count - 1) {
        share = amountCents - distributed; // ensure total matches exactly
      } else {
        share = Math.round(amountCents * (pct / 100));
        distributed += share;
      }
      splits.push({ user_id: m.id, amount_cents: share, split_value: pct });
    });
  } else if (splitType === 'share') {
    // splitDetails: "Aisha 1; Rohan 2; Priya 1; Dev 2"
    const detailsMap = {};
    if (typeof splitDetails === 'string') {
      splitDetails.split(';').forEach(p => {
        const parts = p.trim().split(/\s+/);
        if (parts.length >= 2) {
          detailsMap[parts[0].toLowerCase()] = parseFloat(parts[1]);
        }
      });
    } else {
      Object.keys(splitDetails).forEach(k => {
        detailsMap[k.toLowerCase()] = splitDetails[k];
      });
    }

    let totalShares = 0;
    members.forEach(m => {
      totalShares += (detailsMap[m.username.toLowerCase()] || 0);
    });

    if (totalShares === 0) totalShares = count; // Fallback to equal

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
  }

  return splits;
}

// Add a manual expense
app.post('/api/expenses', async (req, res) => {
  const { group_id, paid_by_user_id, description, amount, currency, split_type, split_with, split_details, date, notes } = req.body;
  try {
    const amountCents = Math.round(amount * 100);
    const dbDate = parseDate(date) || date;
    const exchangeRate = currency === 'USD' ? 83 : 1;

    // Fetch members involved
    const userQueries = split_with.map(name => 
      db.get('SELECT id, username, display_name FROM users WHERE username = ?', [name.toLowerCase()])
    );
    const members = (await Promise.all(userQueries)).filter(Boolean);

    // Insert expense
    const expResult = await db.run(`
      INSERT INTO expenses (group_id, paid_by_user_id, description, amount_cents, currency, exchange_rate, split_type, expense_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [group_id, paid_by_user_id, description, amountCents, currency, exchangeRate, split_type, dbDate, notes]);

    const expenseId = expResult.lastID;

    // Calculate splits
    const splits = calculateSplits(amountCents, split_type, members, split_details);

    // Save splits
    for (const s of splits) {
      await db.run(`
        INSERT INTO expense_splits (expense_id, user_id, amount_cents, split_value)
        VALUES (?, ?, ?, ?)
      `, [expenseId, s.user_id, s.amount_cents, s.split_value]);
    }

    res.json({ message: 'Expense added successfully', expenseId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add a manual settlement
app.post('/api/settlements', async (req, res) => {
  const { group_id, payer_id, payee_id, amount, currency, date, notes } = req.body;
  try {
    const amountCents = Math.round(amount * 100);
    const dbDate = parseDate(date) || date;
    const exchangeRate = currency === 'USD' ? 83 : 1;

    await db.run(`
      INSERT INTO settlements (group_id, payer_id, payee_id, amount_cents, currency, exchange_rate, settlement_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [group_id, payer_id, payee_id, amountCents, currency, exchangeRate, dbDate, notes]);

    res.json({ message: 'Settlement recorded successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete an expense or settlement (needed for editing/correcting)
app.delete('/api/expenses/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM expenses WHERE id = ?', [req.params.id]);
    res.json({ message: 'Expense deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/settlements/:id', async (req, res) => {
  try {
    await db.run('DELETE FROM settlements WHERE id = ?', [req.params.id]);
    res.json({ message: 'Settlement deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- DYNAMIC BALANCES & ROHAN'S LEDGER TRACE ---
app.get('/api/groups/:id/balances', async (req, res) => {
  const groupId = req.params.id;
  try {
    const users = await db.all('SELECT id, username, display_name FROM users');
    const netBalances = {};
    const ledger = {};

    users.forEach(u => {
      netBalances[u.id] = 0;
      ledger[u.id] = [];
    });

    // 1. Process all expenses
    const expenses = await db.all('SELECT * FROM expenses WHERE group_id = ?', [groupId]);
    for (const exp of expenses) {
      const payerId = exp.paid_by_user_id;
      // Fetch splits in INR (multiply by exchange rate)
      const splits = await db.all('SELECT * FROM expense_splits WHERE expense_id = ?', [exp.id]);
      
      const amtInr = exp.amount_cents * exp.exchange_rate;
      
      // The payer gets credited the total amount in INR
      netBalances[payerId] += amtInr;
      ledger[payerId].push({
        type: 'credit',
        amount: amtInr / 100,
        description: exp.description,
        date: exp.expense_date,
        currency: exp.currency,
        orig_amount: exp.amount_cents / 100,
        details: 'You paid'
      });

      // The split members get debited their share in INR
      splits.forEach(s => {
        const splitAmtInr = s.amount_cents * exp.exchange_rate;
        netBalances[s.user_id] -= splitAmtInr;
        
        ledger[s.user_id].push({
          type: 'debit',
          amount: splitAmtInr / 100,
          description: exp.description,
          date: exp.expense_date,
          currency: exp.currency,
          orig_amount: s.amount_cents / 100,
          details: `Split share (paid by ${users.find(u => u.id === payerId)?.display_name})`
        });
      });
    }

    // 2. Process all settlements
    const settlements = await db.all('SELECT * FROM settlements WHERE group_id = ?', [groupId]);
    settlements.forEach(s => {
      const payerId = s.payer_id;
      const payeeId = s.payee_id;
      const amtInr = s.amount_cents * s.exchange_rate;

      // Payer is credited (they sent money, reducing their debt or increasing what they are owed)
      netBalances[payerId] += amtInr;
      ledger[payerId].push({
        type: 'settlement_sent',
        amount: amtInr / 100,
        description: s.notes || `Paid back to ${users.find(u => u.id === payeeId)?.display_name}`,
        date: s.settlement_date,
        currency: s.currency,
        orig_amount: s.amount_cents / 100,
        details: `Sent settlement to ${users.find(u => u.id === payeeId)?.display_name}`
      });

      // Payee is debited (they received cash, reducing their credit or increasing what they owe)
      netBalances[payeeId] -= amtInr;
      ledger[payeeId].push({
        type: 'settlement_received',
        amount: amtInr / 100,
        description: s.notes || `Received payment from ${users.find(u => u.id === payerId)?.display_name}`,
        date: s.settlement_date,
        currency: s.currency,
        orig_amount: s.amount_cents / 100,
        details: `Received settlement from ${users.find(u => u.id === payerId)?.display_name}`
      });
    });

    // 3. Minimize debts (Aisha's simple summary)
    const creditors = [];
    const debtors = [];
    
    users.forEach(u => {
      const bal = netBalances[u.id];
      // Round to nearest integer cents to avoid float glitches
      const roundedBal = Math.round(bal);
      if (roundedBal > 0) {
        creditors.push({ id: u.id, name: u.display_name, balance: roundedBal });
      } else if (roundedBal < 0) {
        debtors.push({ id: u.id, name: u.display_name, balance: roundedBal });
      }
    });

    // Sort: Creditors descending, Debtors ascending (most negative first)
    creditors.sort((a, b) => b.balance - a.balance);
    debtors.sort((a, b) => a.balance - b.balance);

    const simpleSettlements = [];
    let cIdx = 0;
    let dIdx = 0;

    // Clone balances for transaction matching
    const creds = creditors.map(c => ({ ...c }));
    const debts = debtors.map(d => ({ ...d }));

    while (cIdx < creds.length && dIdx < debts.length) {
      const creditor = creds[cIdx];
      const debtor = debts[dIdx];

      const oweAmount = Math.abs(debtor.balance);
      const creditAmount = creditor.balance;

      const settled = Math.min(oweAmount, creditAmount);

      simpleSettlements.push({
        from: debtor.name,
        from_id: debtor.id,
        to: creditor.name,
        to_id: creditor.id,
        amount: settled / 100
      });

      debtor.balance += settled;
      creditor.balance -= settled;

      if (Math.abs(debtor.balance) < 1) dIdx++;
      if (creditor.balance < 1) cIdx++;
    }

    // Prepare response mapping for users
    const userSummary = users.map(u => ({
      id: u.id,
      name: u.display_name,
      username: u.username,
      net_balance: Math.round(netBalances[u.id]) / 100,
      ledger: ledger[u.id].sort((a, b) => new Date(b.date) - new Date(a.date))
    }));

    res.json({
      individual_balances: userSummary,
      minimized_settlements: simpleSettlements
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- CSV IMPORT ENDPOINTS (INTERACTIVE FLOW) ---
app.post('/api/import/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  try {
    const csvContent = req.file.buffer.toString('utf-8');
    const rawRows = parseCSV(csvContent);

    // Initialize an import job in draft status
    const impResult = await db.run(
      'INSERT INTO imports (filename, status, created_at) VALUES (?, ?, ?)',
      [req.file.originalname, 'draft', new Date().toISOString().split('T')[0]]
    );
    const importId = impResult.lastID;

    // Scan for anomalies
    const anomalies = await scanForAnomalies(rawRows);

    // Save anomalies in database
    for (const anom of anomalies) {
      await db.run(`
        INSERT INTO import_anomalies (import_id, row_number, description, anomaly_type, raw_row_data, suggested_action, status)
        VALUES (?, ?, ?, ?, ?, ?, 'pending')
      `, [
        importId,
        anom.row_number,
        anom.description,
        anom.anomaly_type,
        JSON.stringify(rawRows.find(r => r._rowNumber === anom.row_number)),
        anom.suggested_action
      ]);
    }

    res.json({
      import_id: importId,
      anomalies_count: anomalies.length,
      anomalies: anomalies,
      raw_rows: rawRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Retrieve draft anomalies for resolution UI
app.get('/api/import/:id/anomalies', async (req, res) => {
  try {
    const anomalies = await db.all(
      'SELECT * FROM import_anomalies WHERE import_id = ? ORDER BY row_number ASC',
      [req.params.id]
    );
    res.json(anomalies);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Commit the import with resolution data
app.post('/api/import/:id/commit', async (req, res) => {
  const importId = req.params.id;
  const { resolutions } = req.body; // Map of rowNumber -> { action, override_value, winning_row }
  
  try {
    // Verify import is still draft
    const imp = await db.get('SELECT * FROM imports WHERE id = ?', [importId]);
    if (!imp) return res.status(404).json({ error: 'Import job not found' });
    if (imp.status === 'committed') return res.status(400).json({ error: 'Import already committed' });

    // Fetch all anomalies for this import
    const dbAnomalies = await db.all('SELECT * FROM import_anomalies WHERE import_id = ?', [importId]);
    const anomalyMap = {};
    dbAnomalies.forEach(a => {
      anomalyMap[a.row_number] = a;
    });

    // We fetch users for mapping
    const dbUsers = await db.all('SELECT id, username, display_name FROM users');
    const userMap = {};
    dbUsers.forEach(u => {
      userMap[u.username.toLowerCase()] = u.id;
      userMap[u.display_name.toLowerCase()] = u.id;
    });

    // Helper to get user ID
    const getUserId = (name) => {
      if (!name) return null;
      const clean = name.trim().toLowerCase();
      return userMap[clean] || null;
    };

    const importReport = [];
    const rowsToProcess = resolutions.rows; // All processed CSV rows sent from frontend after resolution
    const processedExpenseIds = new Set();
    const rowsSkipped = [];
    const rowsImported = [];
    
    // Begin processing each row in order
    for (const row of rowsToProcess) {
      const rowNum = row._rowNumber;
      const resolution = resolutions[rowNum] || {};

      // If resolution is SKIP or row is deleted/ignored, skip it
      if (resolution.action === 'SKIP_ROW' || row.amount == 0 || resolution.action === 'IGNORE') {
        rowsSkipped.push({ rowNumber: rowNum, description: row.description, action: 'Skipped' });
        importReport.push({ row: rowNum, status: 'SKIPPED', description: row.description, action: 'Skipped zero amount or manual ignore.' });
        continue;
      }

      // If it is a duplicate conflict and this row was NOT selected as the winner, skip it
      if (resolution.action === 'CHOOSE_WINNING_ROW' && resolution.winning_row && parseInt(resolution.winning_row) !== rowNum) {
        rowsSkipped.push({ rowNumber: rowNum, description: row.description, action: 'Merged duplicate' });
        importReport.push({ row: rowNum, status: 'SKIPPED', description: row.description, action: `Merged duplicate (Row ${resolution.winning_row} won).` });
        continue;
      }

      // 1. Resolve date
      let finalDate = parseDate(row.date) || row.date;
      if (resolution.action === 'RESOLVE_AMBIGUOUS_DATE' && resolution.override_value) {
        finalDate = resolution.override_value;
      }

      // 2. Resolve Payer
      let payerName = row.paid_by;
      if (resolution.action === 'MAP_USER' && resolution.override_value) {
        payerName = resolution.override_value;
      } else if (resolution.action === 'TRIM_NAME' && resolution.override_value) {
        payerName = resolution.override_value;
      } else if (resolution.action === 'CORRECT_CASING' && resolution.override_value) {
        payerName = resolution.override_value;
      } else if (resolution.action === 'ASSIGN_PAYER' && resolution.override_value) {
        payerName = resolution.override_value;
      }

      const payerId = getUserId(payerName);
      if (!payerId) {
        // Fallback or error if payer still unmapped
        importReport.push({ row: rowNum, status: 'FAILED', description: row.description, error: 'Unresolved payer mapping' });
        continue;
      }

      // 3. Resolve Amount
      let finalAmount = cleanAmount(row.amount);
      if (resolution.action === 'CLEAN_NUMBER' && resolution.override_value !== undefined) {
        finalAmount = parseFloat(resolution.override_value);
      } else if (resolution.action === 'ROUND_NUMBER' && resolution.override_value !== undefined) {
        finalAmount = parseFloat(resolution.override_value);
      } else if (resolution.action === 'TREAT_AS_REFUND') {
        finalAmount = -Math.abs(finalAmount); // refund
      }

      const amountCents = Math.round(finalAmount * 100);

      // 4. Resolve Currency & Convert to INR
      let finalCurrency = row.currency || 'INR';
      let exchangeRate = 1.0;
      if (finalCurrency.toUpperCase() === 'USD') {
        exchangeRate = 83.0; // conversion rate
      }
      if (resolution.action === 'CONVERT_CURRENCY' && resolution.override_value) {
        exchangeRate = parseFloat(resolution.override_value);
      }

      // 5. Handle settlement reclassification
      const isReclassifiedSettlement = (resolution.action === 'RECLASSIFY_SETTLEMENT') || 
                                       (!row.split_type && row.description.toLowerCase().includes('paid') && row.description.toLowerCase().includes('back'));

      if (isReclassifiedSettlement) {
        // Record as Settlement
        // split_with is the payee (Aisha)
        const payeeName = row.split_with;
        const payeeId = getUserId(payeeName);
        if (payeeId) {
          await db.run(`
            INSERT INTO settlements (group_id, payer_id, payee_id, amount_cents, currency, exchange_rate, settlement_date, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `, [1, payerId, payeeId, Math.abs(amountCents), finalCurrency, exchangeRate, finalDate, row.notes || 'Settlement imported from CSV']);
          
          rowsImported.push({ rowNumber: rowNum, type: 'Settlement', description: row.description });
          importReport.push({ row: rowNum, status: 'IMPORTED_AS_SETTLEMENT', description: row.description, action: `Reclassified as settlement from ${payerName} to ${payeeName}.` });
        } else {
          importReport.push({ row: rowNum, status: 'FAILED', description: row.description, error: 'Unresolved payee mapping for settlement' });
        }
        continue;
      }

      // 6. Split Calculations
      let finalSplitType = row.split_type || 'equal';
      let splitDetails = row.split_details;
      if (resolution.action === 'PRO_RATE_PERCENTAGES' && resolution.override_value) {
        splitDetails = resolution.override_value;
      }

      // Find split names (excluding inactive ones)
      let splitWithNames = row.split_with.split(';').map(n => n.trim());
      
      // If resolving inactive members by excluding them
      if (resolution.action === 'EXCLUDE_INACTIVE_MEMBER' && resolution.override_value) {
        const toExclude = resolution.override_value.split(';');
        splitWithNames = splitWithNames.filter(n => !toExclude.includes(n));
      }

      // Handle external member resolution
      if (resolution.action === 'RESOLVE_EXTERNAL_MEMBER') {
        if (resolution.override_value === 'ADD_TEMPORARY') {
          // Keep the external member in split, but we must have a user record for them!
          const extName = row.split_with.split(';').find(n => !validUsernames.includes(n.toLowerCase()));
          if (extName) {
            // Check if user exists, else create
            let extUser = await db.get('SELECT id FROM users WHERE username = ?', [extName.toLowerCase()]);
            if (!extUser) {
              const resCreate = await db.run(
                'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
                [extName.toLowerCase(), 'sha256:pbkdf2:dummy', extName]
              );
              userMap[extName.toLowerCase()] = resCreate.lastID;
              // Add to membership
              await db.run('INSERT INTO group_memberships (group_id, user_id, joined_at) VALUES (?, ?, ?)', [1, resCreate.lastID, finalDate]);
            }
          }
        } else if (resolution.override_value === 'ABSORB_BY_PAYER') {
          // Exclude external member from split_with
          const validUsernames = dbUsers.map(u => u.username.toLowerCase());
          splitWithNames = splitWithNames.filter(n => validUsernames.includes(n.toLowerCase()));
        }
      }

      const activeSplitMembers = [];
      for (const name of splitWithNames) {
        const uid = getUserId(name);
        if (uid) {
          activeSplitMembers.push({ id: uid, username: name });
        }
      }

      // Insert Expense
      const expResult = await db.run(`
        INSERT INTO expenses (group_id, paid_by_user_id, description, amount_cents, currency, exchange_rate, split_type, expense_date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [1, payerId, row.description, amountCents, finalCurrency, exchangeRate, finalSplitType, finalDate, row.notes]);
      
      const expenseId = expResult.lastID;

      // Calculate splits
      const splits = calculateSplits(amountCents, finalSplitType, activeSplitMembers, splitDetails);

      // Save splits
      for (const s of splits) {
        await db.run(`
          INSERT INTO expense_splits (expense_id, user_id, amount_cents, split_value)
          VALUES (?, ?, ?, ?)
        `, [expenseId, s.user_id, s.amount_cents, s.split_value]);
      }

      rowsImported.push({ rowNumber: rowNum, type: 'Expense', description: row.description });
      
      let actionDesc = `Imported as ${finalSplitType} split.`;
      if (anomalyMap[rowNum]) {
        actionDesc += ` Resolved anomaly: ${anomalyMap[rowNum].anomaly_type} by applying ${resolution.action}.`;
      }
      importReport.push({ row: rowNum, status: 'IMPORTED_AS_EXPENSE', description: row.description, action: actionDesc });
    }

    // Commit import job
    await db.run('UPDATE imports SET status = ?, resolved_at = ? WHERE id = ?', ['committed', new Date().toISOString().split('T')[0], importId]);
    
    // Update anomaly table status
    for (const rowNumStr of Object.keys(resolutions)) {
      const rowNum = parseInt(rowNumStr);
      if (anomalyMap[rowNum]) {
        await db.run(
          'UPDATE import_anomalies SET status = ?, resolved_action = ? WHERE import_id = ? AND row_number = ?',
          ['resolved', resolutions[rowNum].action, importId, rowNum]
        );
      }
    }

    res.json({
      message: 'CSV imported and committed successfully',
      imported_count: rowsImported.length,
      skipped_count: rowsSkipped.length,
      report: importReport
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve static files from React build
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(__dirname, '../frontend/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/dist/index.html'));
});

app.listen(port, () => {
  console.log(`Backend server running on port ${port}`);
});
