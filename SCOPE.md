# Scope & Anomaly Log - Shared Expenses App

This document logs the database schema and the 17+ deliberate data anomalies detected in the raw CSV data, detailing the automated detection rules and the user-approved resolution policies implemented.

---

## 1. Database Schema (SQLite Relational)

We use a relational SQLite database with foreign key constraints enabled. All monetary values are stored as integers in **cents** to prevent float precision errors.

### Users Table (`users`)
Stores the flatmates and guests:
*   `id` (INTEGER, Primary Key)
*   `username` (TEXT, Unique, Case-Insensitive)
*   `password_hash` (TEXT)
*   `display_name` (TEXT)

### Groups Table (`groups`)
*   `id` (INTEGER, Primary Key)
*   `name` (TEXT)
*   `description` (TEXT)

### Group Memberships Table (`group_memberships`)
Tracks membership timelines:
*   `id` (INTEGER, Primary Key)
*   `group_id` (INTEGER, Foreign Key -> `groups.id` ON DELETE CASCADE)
*   `user_id` (INTEGER, Foreign Key -> `users.id` ON DELETE CASCADE)
*   `joined_at` (TEXT, Date format YYYY-MM-DD)
*   `left_at` (TEXT, Date format YYYY-MM-DD, NULL if active)

### Expenses Table (`expenses`)
*   `id` (INTEGER, Primary Key)
*   `group_id` (INTEGER, Foreign Key -> `groups.id` ON DELETE CASCADE)
*   `paid_by_user_id` (INTEGER, Foreign Key -> `users.id` ON DELETE CASCADE)
*   `description` (TEXT)
*   `amount_cents` (INTEGER)
*   `currency` (TEXT)
*   `exchange_rate` (REAL)
*   `split_type` (TEXT: `equal`, `unequal`, `percentage`, `share`)
*   `expense_date` (TEXT, YYYY-MM-DD)
*   `notes` (TEXT)

### Expense Splits Table (`expense_splits`)
*   `id` (INTEGER, Primary Key)
*   `expense_id` (INTEGER, Foreign Key -> `expenses.id` ON DELETE CASCADE)
*   `user_id` (INTEGER, Foreign Key -> `users.id` ON DELETE CASCADE)
*   `amount_cents` (INTEGER, calculated share in cents)
*   `split_value` (REAL, original split weight, percentage, or share)

### Settlements Table (`settlements`)
Tracks repayment transactions:
*   `id` (INTEGER, Primary Key)
*   `group_id` (INTEGER, Foreign Key -> `groups.id` ON DELETE CASCADE)
*   `payer_id` (INTEGER, Foreign Key -> `users.id` ON DELETE CASCADE)
*   `payee_id` (INTEGER, Foreign Key -> `users.id` ON DELETE CASCADE)
*   `amount_cents` (INTEGER)
*   `currency` (TEXT)
*   `exchange_rate` (REAL)
*   `settlement_date` (TEXT, YYYY-MM-DD)
*   `notes` (TEXT)

### Imports Table (`imports`)
*   `id` (INTEGER, Primary Key)
*   `filename` (TEXT)
*   `status` (TEXT: `draft`, `committed`)
*   `created_at` (TEXT)

### Import Anomalies Table (`import_anomalies`)
*   `id` (INTEGER, Primary Key)
*   `import_id` (INTEGER, Foreign Key -> `imports.id` ON DELETE CASCADE)
*   `row_number` (INTEGER)
*   `description` (TEXT)
*   `anomaly_type` (TEXT)
*   `raw_row_data` (TEXT, JSON representation)
*   `suggested_action` (TEXT)
*   `resolved_action` (TEXT)
*   `status` (TEXT: `pending`, `resolved`)

---

## 2. CSV Anomaly Log & Resolution Policies

Below is the list of all anomalies identified in `expenses_export.csv`:

| Row | Item Description | Anomaly Detected | Detection Rule | Handling Policy / Action Taken |
| :--- | :--- | :--- | :--- | :--- |
| **6** | dinner - marina bites | Duplicate Entry | Same date, amount, and payer as Row 5, with similar description. | **SKIP/DELETE**: Ignored this row during import. Row 5 wins. |
| **7** | Electricity Feb | Formatted Number | Amount is string `"1,200"` containing quotes and commas. | **CLEAN NUMBER**: Stripped punctuation, converted to integer `1200`. |
| **9** | Movie night snacks | User Case Mismatch | Payer is lowercase `priya`. | **CORRECT CASING**: Mapped case-insensitively to user `Priya`. |
| **10** | Cylinder refill | Excess Precision | Amount is `899.995` INR (sub-penny float). | **ROUND NUMBER**: Rounded to nearest integer cents: `900.00` INR. |
| **11** | Groceries DMart | User Name Typo | Payer is `Priya S`. | **MAP USER**: Fuzzy-matched and mapped to user `Priya`. |
| **13** | House cleaning supplies | Missing Payer | `paid_by` field is empty. | **ASSIGN PAYER**: Prompted user in UI; mapped to `Aisha` (or custom select). |
| **14** | Rohan paid Aisha back | Settlement as Expense | Missing split type, payer/recipient notes indicate a settlement. | **RECLASSIFY SETTLEMENT**: Imported as a peer-to-peer repayment instead of expense. |
| **15** | Pizza Friday | Percentage Mismatch | Split percentages sum to `110%` instead of `100%`. | **PRO-RATE PERCENTAGES**: Adjusted percentages proportionally to sum to `100%`. |
| **16** | March rent | Inconsistent Date Format | Date is `01/03/2026` instead of `YYYY-MM-DD`. | **STANDARDIZE DATE**: Parsed as DD/MM/YYYY and stored as `2026-03-01`. |
| **20** | Goa villa booking | Foreign Currency | Currency is `USD` ($540). | **CONVERT CURRENCY**: Converted to INR at rate `83` (₹44,820.00). |
| **21** | Beach shack lunch | Foreign Currency | Currency is `USD` ($84). | **CONVERT CURRENCY**: Converted to INR at rate `83` (₹6,972.00). |
| **23** | Parasailing | External Split Member | `split_with` includes `Dev's friend Kabir` (non-member). | **ABSORB SHARE / TEMPORARY MEMBER**: Excluded Kabir and absorbed by payer Dev, or added Kabir as temporary. |
| **24** | Dinner at Thalassa | Conflicting Duplicate | Aisha logs 2400 INR; Rohan logs 2450 INR for same dinner on same date. | **CHOOSE WINNING ROW**: Prompted user in UI; skipped Row 24 (Aisha), Row 25 (Rohan) won. |
| **26** | Parasailing refund | Negative Refund | Amount is `-30` USD (refund). | **TREAT AS REFUND**: Stored as negative expense split to refund all members proportionally. |
| **27** | Airport cab | Name Whitespace & Date Year | Payer is `rohan ` (trailing space). Date is `Mar 14` (missing year). | **TRIM & INFER YEAR**: Trimmed name to `Rohan`. Inferred year `2026` (`2026-03-14`). |
| **28** | Groceries DMart | Missing Currency | Currency is empty. | **DEFAULT INR**: Defaulted currency to group default (`INR`). |
| **31** | Dinner order Swiggy | Zero Amount | Amount is `0` INR. | **SKIP ROW**: Ignored during import. |
| **32** | Weekend brunch | Percentage Mismatch | Percentages sum to `110%`. | **PRO-RATE PERCENTAGES**: Adjusted to sum to 100%. |
| **34** | Deep cleaning service | Ambiguous Date | Date is `04/05/2026` (April 5 or May 4?). | **RESOLVE AMBIGUOUS DATE**: Standardized to `2026-04-05` based on surrounding April timeline. |
| **36** | Groceries BigBasket | Inactive Member Split | Split includes `Meera` on April 2, but she left March 31. | **EXCLUDE INACTIVE MEMBER**: Recalculated split among active members only (Aisha, Rohan, Priya). |
| **38** | Sam deposit share | Settlement as Expense | Sam pays Aisha 15000 INR (deposit share). | **RECLASSIFY SETTLEMENT**: Imported as peer-to-peer settlement from Sam to Aisha. |
| **42** | Furniture for common room | Inconsistent Split Details | Split type `equal` but details provide shares. | **IGNORE DETAILS**: Split equally as details match equal distribution. |
