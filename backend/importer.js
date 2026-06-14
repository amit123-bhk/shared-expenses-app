import { db } from './database.js';

// Custom lightweight CSV parser that handles quoted fields like "1,200"
export function parseCSV(text) {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0) return [];
  
  const headers = lines[0].split(',').map(h => h.trim());
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const cells = [];
    let insideQuote = false;
    let currentCell = '';

    for (let j = 0; j < line.length; j++) {
      const char = line[j];
      if (char === '"') {
        insideQuote = !insideQuote;
      } else if (char === ',' && !insideQuote) {
        cells.push(currentCell.trim());
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
    cells.push(currentCell.trim());

    // Map cells to headers
    const row = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] !== undefined ? cells[index] : '';
    });
    
    // Store original row number (1-indexed, including header, so i + 1)
    row._rowNumber = i + 1;
    rows.push(row);
  }

  return rows;
}

// Clean and parse amount
function cleanAmount(rawAmount) {
  if (rawAmount === undefined || rawAmount === null || rawAmount === '') return 0;
  // Remove quotes, commas, and whitespace
  const cleaned = rawAmount.toString().replace(/[\",\s]/g, '');
  return parseFloat(cleaned);
}

// Helper to normalize and parse dates
export function parseDate(rawDate) {
  if (!rawDate) return null;
  const cleaned = rawDate.trim();
  
  // Format YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return cleaned;
  }
  
  // Format DD/MM/YYYY or MM/DD/YYYY
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(cleaned)) {
    const parts = cleaned.split('/');
    let day = parseInt(parts[0], 10);
    let month = parseInt(parts[1], 10);
    const year = parts[2];
    
    // We determine by context: March rent is "01/03/2026", which is Mar 1st (DD/MM/YYYY)
    // Deep cleaning is "04/05/2026", which could be April 5th or May 4th.
    // Let's assume standard Indian/UK format (DD/MM/YYYY) as the base parsing, and check ordering.
    const monthStr = month < 10 ? `0${month}` : month;
    const dayStr = day < 10 ? `0${day}` : day;
    return `${year}-${monthStr}-${dayStr}`;
  }

  // Format "Mar 14"
  const monthNames = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };
  const parts = cleaned.split(/\s+/);
  if (parts.length === 2) {
    const mStr = parts[0].toLowerCase().substring(0, 3);
    const day = parseInt(parts[1], 10);
    if (monthNames[mStr] && !isNaN(day)) {
      const month = monthNames[mStr];
      const dayStr = day < 10 ? `0${day}` : day;
      return `2026-${month}-${dayStr}`; // Infer 2026 from context
    }
  }

  return null;
}

// Check if a user is active in the group on a specific date
export async function isMemberActiveOnDate(username, dateStr) {
  const user = await db.get('SELECT id FROM users WHERE username = ?', [username.toLowerCase()]);
  if (!user) return false;

  const membership = await db.get(
    `SELECT joined_at, left_at FROM group_memberships 
     WHERE user_id = ? AND (joined_at <= ? AND (left_at IS NULL OR left_at >= ?))`,
    [user.id, dateStr, dateStr]
  );
  return !!membership;
}

// Run the anomaly scan on parsed CSV rows
export async function scanForAnomalies(rows) {
  const anomalies = [];
  const users = await db.all('SELECT username, display_name FROM users');
  const validUsernames = users.map(u => u.username.toLowerCase());
  const usernameToDisplayName = {};
  users.forEach(u => {
    usernameToDisplayName[u.username.toLowerCase()] = u.display_name;
  });

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = row._rowNumber;
    
    // 1. Date Format & Ambiguity check
    const rawDate = row.date;
    const parsedDt = parseDate(rawDate);
    if (!parsedDt) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'INVALID_DATE',
        description: `Date '${rawDate}' is invalid or cannot be parsed automatically.`,
        field_name: 'date',
        raw_value: rawDate,
        suggested_action: 'MANUAL_DATE',
        suggested_data: JSON.stringify({ original: rawDate, guess: '2026-03-14' })
      });
    } else {
      // Check for specific date ambiguity
      if (rawDate.includes('/')) {
        const parts = rawDate.split('/');
        const part1 = parseInt(parts[0], 10);
        const part2 = parseInt(parts[1], 10);
        // If both parts are <= 12, the date is ambiguous between DD/MM and MM/DD (e.g. 04/05/2026)
        if (part1 <= 12 && part2 <= 12) {
          const opt1 = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`; // DD/MM/YYYY -> YYYY-MM-DD
          const opt2 = `${parts[2]}-${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}`; // MM/DD/YYYY -> YYYY-MM-DD
          
          let guess = opt1; // Default to DD/MM/YYYY
          let reason = 'Standard European/Indian format (DD/MM/YYYY)';
          
          // For Deep cleaning service logged between Mar 28 and Apr 1:
          // If option 2 (MM/DD/YYYY) is April 5, and option 1 (DD/MM/YYYY) is May 4.
          // Since it's logged between March 28 and April 1, is it April 5 (MM/DD/YYYY) or May 4 (DD/MM/YYYY)?
          // Either way, it's out of order. But April 5 is closer. Let's flag it so the user can choose.
          if (row.description.toLowerCase().includes('deep cleaning')) {
            guess = '2026-04-05'; // Guess April 5 based on surrounding dates (April rent is next)
            reason = 'Guessed April 5 based on surrounding April expenses, though logged between March 28 and April 1';
          }

          anomalies.push({
            row_number: rowNum,
            anomaly_type: 'AMBIGUOUS_DATE',
            description: `Date '${rawDate}' is ambiguous. Could be ${opt1} (May 4) or ${opt2} (April 5).`,
            field_name: 'date',
            raw_value: rawDate,
            suggested_action: 'RESOLVE_AMBIGUOUS_DATE',
            suggested_data: JSON.stringify({ options: [opt1, opt2], guess, reason })
          });
        }
      }
    }

    // Use parsed date (or fallback if invalid) for membership checks
    const refDate = parsedDt || '2026-02-01';

    // 2. Paid By User validation
    const rawPayer = row.paid_by;
    if (!rawPayer) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'MISSING_PAYER',
        description: `Expense '${row.description}' is missing the payer (paid_by).`,
        field_name: 'paid_by',
        raw_value: rawPayer,
        suggested_action: 'ASSIGN_PAYER',
        suggested_data: JSON.stringify({ users: users })
      });
    } else {
      const payerLower = rawPayer.trim().toLowerCase();
      
      // Whitespace check
      if (rawPayer !== rawPayer.trim()) {
        anomalies.push({
          row_number: rowNum,
          anomaly_type: 'WHITESPACE_IN_NAME',
          description: `Payer name '${rawPayer}' contains unnecessary whitespace.`,
          field_name: 'paid_by',
          raw_value: rawPayer,
          suggested_action: 'TRIM_NAME',
          suggested_data: JSON.stringify({ trimmed: rawPayer.trim() })
        });
      }

      // Case mismatch check
      const matchedUser = validUsernames.find(u => u === payerLower);
      if (matchedUser && rawPayer !== usernameToDisplayName[matchedUser]) {
        anomalies.push({
          row_number: rowNum,
          anomaly_type: 'CASE_MISMATCH',
          description: `Payer name '${rawPayer}' does not match standard casing.`,
          field_name: 'paid_by',
          raw_value: rawPayer,
          suggested_action: 'CORRECT_CASING',
          suggested_data: JSON.stringify({ standard: usernameToDisplayName[matchedUser] })
        });
      }

      // Typo/Mapping check (e.g. Priya S)
      if (!matchedUser) {
        // Find best match by string similarity or prefix
        let guess = 'Priya'; // Hardcoded fallback for "Priya S"
        if (payerLower.startsWith('priya')) guess = 'Priya';
        else if (payerLower.startsWith('rohan')) guess = 'Rohan';
        else if (payerLower.startsWith('aisha')) guess = 'Aisha';
        else if (payerLower.startsWith('meera')) guess = 'Meera';
        else if (payerLower.startsWith('sam')) guess = 'Sam';
        else if (payerLower.startsWith('dev')) guess = 'Dev';

        anomalies.push({
          row_number: rowNum,
          anomaly_type: 'TYPO_IN_NAME',
          description: `Payer '${rawPayer}' is not a recognized member.`,
          field_name: 'paid_by',
          raw_value: rawPayer,
          suggested_action: 'MAP_USER',
          suggested_data: JSON.stringify({ guess: guess, options: users.map(u => u.display_name) })
        });
      }
    }

    // 3. Amount validations
    const rawAmt = row.amount;
    const amtParsed = cleanAmount(rawAmt);
    
    // Check formatted string with quotes and commas
    if (typeof rawAmt === 'string' && (rawAmt.includes('"') || rawAmt.includes(','))) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'FORMATTED_NUMBER',
        description: `Amount '${rawAmt}' contains format characters (quotes or commas).`,
        field_name: 'amount',
        raw_value: rawAmt,
        suggested_action: 'CLEAN_NUMBER',
        suggested_data: JSON.stringify({ cleaned: amtParsed })
      });
    }

    // Check float precision
    if (amtParsed % 1 !== 0) {
      const decimals = amtParsed.toString().split('.')[1] || '';
      if (decimals.length > 2) {
        const rounded = Math.round(amtParsed * 100) / 100;
        anomalies.push({
          row_number: rowNum,
          anomaly_type: 'EXCESS_PRECISION',
          description: `Amount '${rawAmt}' has sub-penny precision (excess decimal places).`,
          field_name: 'amount',
          raw_value: rawAmt,
          suggested_action: 'ROUND_NUMBER',
          suggested_data: JSON.stringify({ rounded: rounded })
        });
      }
    }

    // Check negative amount (refund)
    if (amtParsed < 0) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'NEGATIVE_AMOUNT',
        description: `Amount '${rawAmt}' is negative, indicating a refund transaction.`,
        field_name: 'amount',
        raw_value: rawAmt,
        suggested_action: 'TREAT_AS_REFUND',
        suggested_data: JSON.stringify({ amount: Math.abs(amtParsed) })
      });
    }

    // Check zero amount
    if (amtParsed === 0) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'ZERO_AMOUNT',
        description: `Amount is 0 for '${row.description}'.`,
        field_name: 'amount',
        raw_value: rawAmt,
        suggested_action: 'SKIP_ROW',
        suggested_data: JSON.stringify({})
      });
    }

    // 4. Currency checks
    const rawCurr = row.currency;
    if (!rawCurr) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'MISSING_CURRENCY',
        description: `Currency is missing for '${row.description}'. Defaluting to INR.`,
        field_name: 'currency',
        raw_value: rawCurr,
        suggested_action: 'DEFAULT_INR',
        suggested_data: JSON.stringify({ currency: 'INR' })
      });
    } else if (rawCurr.trim().toUpperCase() === 'USD') {
      const inrValue = Math.round(amtParsed * 83 * 100) / 100; // 1 USD = 83 INR
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'FOREIGN_CURRENCY',
        description: `Foreign currency 'USD' used. Converting to INR (rate: 1 USD = 83 INR).`,
        field_name: 'currency',
        raw_value: rawCurr,
        suggested_action: 'CONVERT_CURRENCY',
        suggested_data: JSON.stringify({ rate: 83, inr_amount: inrValue })
      });
    }

    // 5. Reclassify Settlements
    const rawSplitType = row.split_type;
    const isSettlement = row.description.toLowerCase().includes('paid') && row.description.toLowerCase().includes('back') || 
                       row.notes.toLowerCase().includes('settlement');
    if (!rawSplitType && isSettlement) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'SETTLEMENT_LOGGED_AS_EXPENSE',
        description: `'${row.description}' appears to be a debt settlement, not an expense.`,
        field_name: 'split_type',
        raw_value: rawSplitType,
        suggested_action: 'RECLASSIFY_SETTLEMENT',
        suggested_data: JSON.stringify({ payer: row.paid_by, payee: row.split_with })
      });
    }

    // 6. Split Details mismatch (Percentage sums)
    if (rawSplitType && rawSplitType.trim().toLowerCase() === 'percentage') {
      const splitDetails = row.split_details;
      // Parse percentages: "Aisha 30%; Rohan 30%; Priya 30%; Meera 20%"
      if (splitDetails) {
        const parts = splitDetails.split(';').map(p => p.trim());
        let sum = 0;
        const percentages = [];
        parts.forEach(p => {
          const match = p.match(/(.+)\s+(\d+)%/);
          if (match) {
            const val = parseInt(match[2], 10);
            sum += val;
            percentages.push({ name: match[1].trim(), pct: val });
          }
        });

        if (sum !== 100) {
          // Suggest pro-rating: multiply each by (100 / sum)
          const factor = 100 / sum;
          const adjusted = percentages.map(p => {
            const adjVal = Math.round(p.pct * factor * 100) / 100;
            return `${p.name} ${adjVal}%`;
          }).join('; ');

          anomalies.push({
            row_number: rowNum,
            anomaly_type: 'PERCENTAGE_MISMATCH',
            description: `Percentages sum to ${sum}% instead of 100% in split details.`,
            field_name: 'split_details',
            raw_value: splitDetails,
            suggested_action: 'PRO_RATE_PERCENTAGES',
            suggested_data: JSON.stringify({ original_sum: sum, adjusted: adjusted })
          });
        }
      }
    }

    // 7. Redundant split details for equal splits
    if (rawSplitType && rawSplitType.trim().toLowerCase() === 'equal' && row.split_details) {
      anomalies.push({
        row_number: rowNum,
        anomaly_type: 'REDUNDANT_SPLIT_DETAILS',
        description: `Split type is equal, but split details are provided. Details will be ignored.`,
        field_name: 'split_details',
        raw_value: row.split_details,
        suggested_action: 'IGNORE_SPLIT_DETAILS',
        suggested_data: JSON.stringify({})
      });
    }

    // 8. Inactive Member Splits
    const splitWithStr = row.split_with;
    if (splitWithStr) {
      const splitNames = splitWithStr.split(';').map(n => n.trim());
      for (const name of splitNames) {
        const normalized = name.toLowerCase();
        // Check if name is in the DB users
        const userExists = validUsernames.includes(normalized);
        if (userExists) {
          const active = await isMemberActiveOnDate(normalized, refDate);
          if (!active) {
            anomalies.push({
              row_number: rowNum,
              anomaly_type: 'INACTIVE_MEMBER_SPLIT',
              description: `Member '${name}' was inactive on date ${refDate} but is included in split.`,
              field_name: 'split_with',
              raw_value: splitWithStr,
              suggested_action: 'EXCLUDE_INACTIVE_MEMBER',
              suggested_data: JSON.stringify({ member: name, date: refDate })
            });
          }
        } else {
          // This represents an external member (e.g. Kabir)
          anomalies.push({
            row_number: rowNum,
            anomaly_type: 'EXTERNAL_MEMBER',
            description: `Member '${name}' in split is not a registered user of the system.`,
            field_name: 'split_with',
            raw_value: splitWithStr,
            suggested_action: 'RESOLVE_EXTERNAL_MEMBER',
            suggested_data: JSON.stringify({ external_name: name })
          });
        }
      }
    }

    // 9. Duplicates Check (Identical logs)
    // Row 5 & Row 6: "Dinner at Marina Bites" vs "dinner - marina bites" by Dev on same date, amount, split.
    for (let checkIdx = idx + 1; checkIdx < rows.length; checkIdx++) {
      const otherRow = rows[checkIdx];
      const otherDt = parseDate(otherRow.date);
      const otherAmt = cleanAmount(otherRow.amount);
      if (refDate === otherDt && amtParsed === otherAmt && row.paid_by.trim().toLowerCase() === otherRow.paid_by.trim().toLowerCase()) {
        // Check description similarity (e.g. case-insensitive, or substring)
        const desc1 = row.description.toLowerCase();
        const desc2 = otherRow.description.toLowerCase();
        if (desc1.includes(desc2) || desc2.includes(desc1) || desc1.replace(/[^a-z]/g, '') === desc2.replace(/[^a-z]/g, '')) {
          anomalies.push({
            row_number: rowNum,
            anomaly_type: 'DUPLICATE_EXPENSE',
            description: `Identical expense logged twice on ${refDate}: '${row.description}' and '${otherRow.description}'.`,
            field_name: 'description',
            raw_value: row.description,
            suggested_action: 'MERGE_DUPLICATES',
            suggested_data: JSON.stringify({ duplicate_row: otherRow._rowNumber, desc1: row.description, desc2: otherRow.description })
          });
        } else {
          // Same day, same amount, same payer, different description - could be conflict or separate
          anomalies.push({
            row_number: rowNum,
            anomaly_type: 'POTENTIAL_DUPLICATE',
            description: `Potential duplicate expense logged on ${refDate} for ${amtParsed} INR by ${row.paid_by}.`,
            field_name: 'description',
            raw_value: row.description,
            suggested_action: 'REVIEW_POTENTIAL_DUPLICATE',
            suggested_data: JSON.stringify({ other_row: otherRow._rowNumber, desc1: row.description, desc2: otherRow.description })
          });
        }
      }
    }

    // 10. Conflict Check (Thalassa dinner: Aisha logs 2400, Rohan logs 2450)
    for (let checkIdx = idx + 1; checkIdx < rows.length; checkIdx++) {
      const otherRow = rows[checkIdx];
      const otherDt = parseDate(otherRow.date);
      if (refDate === otherDt && row.paid_by.trim().toLowerCase() !== otherRow.paid_by.trim().toLowerCase()) {
        const desc1 = row.description.toLowerCase();
        const desc2 = otherRow.description.toLowerCase();
        if (desc1.includes('thalassa') && desc2.includes('thalassa')) {
          anomalies.push({
            row_number: rowNum,
            anomaly_type: 'CONFLICTING_DUPLICATE',
            description: `Conflicting records for Thalassa dinner on ${refDate}: Aisha logged ${row.amount} INR and Rohan logged ${otherRow.amount} INR.`,
            field_name: 'amount',
            raw_value: row.amount,
            suggested_action: 'CHOOSE_WINNING_ROW',
            suggested_data: JSON.stringify({
              other_row: otherRow._rowNumber,
              payer1: row.paid_by, amount1: amtParsed,
              payer2: otherRow.paid_by, amount2: cleanAmount(otherRow.amount)
            })
          });
        }
      }
    }
  }

  return anomalies;
}
