# SpreeSplit - Shared Expenses App

SpreeSplit is a full-stack web application designed for flatmates to track shared expenses, manage dynamic group memberships over time, resolve historical spreadsheet data problems interactively, and settle debts with minimized peer-to-peer payments.

This application is built in response to the **Spreetail Shared Expenses App** assignment, resolving 17+ historical spreadsheet anomalies in `expenses_export.csv` through a dedicated **Anomaly Resolution Dashboard** UI.

---

## 🚀 Tech Stack

SpreeSplit is built using a **MERN-like Stack** adapted for relational database requirements:
*   **Frontend:** React (Vite) styled with custom premium Glassmorphic CSS.
*   **Backend:** Node.js + Express API.
*   **Database:** Relational SQLite database.
*   **AI Collaborator:** Antigravity (Gemini 3.5 Flash).

---

## 📁 Project Structure

```text
shared-expenses-app/
├── backend/                  # Express API Server & SQLite DB
│   ├── database.js           # DB Migrations, Seeding, and Promise wrappers
│   ├── database.db           # SQLite database file (auto-generated)
│   ├── importer.js           # CSV parsing and Anomaly Detection engine
│   ├── server.js             # API route controllers & debt minimizer
│   ├── verify_balances.js    # Automated balance verification test runner
│   └── package.json
├── frontend/                 # React UI Dashboard (Vite)
│   ├── src/
│   │   ├── App.jsx           # Main React component, state, and routers
│   │   ├── main.jsx          # DOM rendering entry point
│   │   └── index.css         # Glassmorphic Dark-Mode CSS design system
│   ├── package.json
│   └── vite.config.js
├── expenses_export.csv       # Original spreadsheet export containing anomalies
├── README.md                 # Setup instructions and AI details
├── SCOPE.md                  # Anomaly log & database schema
├── DECISIONS.md              # Decision log & architectural rationales
├── AI_USAGE.md               # AI prompts and error handling logs
└── import_report.md          # Row-by-row ingestion analysis report
```

---

## ⚙️ Installation & Setup

Make sure you have [Node.js](https://nodejs.org/) installed (v18+ recommended).

### 1. Install Dependencies
You can install dependencies for the root, backend, and frontend with a single command from the project root folder:
```bash
npm run install-all
```

### 2. Run the Application
Start both the Express backend API and Vite React frontend concurrently in development mode:
```bash
npm run dev
```
Once started:
*   **Frontend Client:** Runs at [http://localhost:5173/](http://localhost:5173/)
*   **Backend API:** Runs at [http://localhost:5000/](http://localhost:5000/)

### 3. Log In (Mock Auth)
To enter the dashboard, click on any of the seeded flatmates:
*   **Aisha**
*   **Rohan**
*   **Priya**
*   **Meera** (left the group March 31, 2026)
*   **Sam** (joined the group April 8, 2026)
*   **Dev** (temporary guest for the trip)

---

## 🧪 Running Automated Tests

We have created an automated test script to verify database migrations, CSV ingestion parsing, and balance calculations. To run it:

```bash
cd backend
node verify_balances.js
```

The test suite will:
1.  Initialize/Reset the database.
2.  Parse `expenses_export.csv`.
3.  Inject mock anomaly resolutions (USD conversions, duplicate merging, pro-rating percentages, timeline exclusions).
4.  Print the resulting net balances and verify that **Balances sum to exactly 0 (Conservation of Balances)**.

---

## 🌟 Key Product Features

1.  **Aisha's Request:** One simple minimized peer-to-peer repayment list ("Who pays whom, how much, done").
2.  **Rohan's Request:** Clear transaction tracer ("No magic numbers"). Click **Trace Calculations** on the dashboard to see the exact ledger entries (credits, debits, splits, and payments) that sum to your balance.
3.  **Priya's Request:** Foreign currency (USD) values are converted to INR at an exchange rate of `1 USD = 83 INR` (or custom user-input rate during import).
4.  **Sam & Meera's Request:** Dynamic timelines in the **Members & Timelines** tab allow flatmates to join or leave the group. Expenses are only divided among active members on the transaction date (e.g. Sam is not charged for March electricity; Meera is not charged for April rent).
5.  **Meera's Approval Request:** The CSV **Import CSV** tab launches an interactive dashboard where users see all 33 detected anomalies (duplicates, casing issues, currency issues, timeline conflicts) and approve resolutions before committing.
