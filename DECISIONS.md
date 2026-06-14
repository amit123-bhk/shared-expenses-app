# Decision Log - Shared Expenses App

This document records the major design, product, and engineering decisions made during the development of the Shared Expenses App, outlining the alternatives considered and the rationale behind each choice.

---

## 1. Tech Stack: Relational MERN (React, Express, Node.js, SQLite)

*   **Options Considered:**
    1.  *Standard MERN Stack (MongoDB, Express, React, Node.js):* Easiest for JavaScript full-stack development, but MongoDB is a NoSQL/document database, which violates the core assignment requirement: "Use relational DBs only".
    2.  *Express + SQLite + Vanilla JS Frontend:* Lightweight and fast with zero compile steps, but harder to scale for interactive wizard-like flows (e.g., resolving 17 different anomalies interactively).
    3.  *Relational MERN Stack (SQLite, Express, React, Node.js) [CHOSEN]:* Replaces MongoDB with SQLite, keeping the backend (Express/Node) and frontend (React via Vite) intact.
*   **Rationale:** SQLite is a full relational database, satisfying the project requirements while requiring zero server-side setup (creating a `.db` file in the project). Pairing it with React allows us to build a highly responsive, high-fidelity user interface for the Interactive Anomaly Resolver.

---

## 2. Integer Cents Representation for Currency

*   **Options Considered:**
    1.  *Double/Float Database Types:* Storing values like `899.995` or `12.50` directly as decimals.
    2.  *Integer Cents (Paise) [CHOSEN]:* Multiplying all decimal inputs by 100 and storing them as integers (e.g., ₹899.995 is rounded to ₹900.00 and stored as `90000` cents).
*   **Rationale:** Storing money as floats leads to IEEE 754 rounding errors over time (e.g., `0.1 + 0.2 = 0.30000000000000004`), which is unacceptable for financial ledgers. Storing values in integer cents guarantees mathematical exactness. Any fractions of a penny are rounded during ingestion and distributed evenly in splits.

---

## 3. Dynamic Balance Queries (On-the-Fly Calculation)

*   **Options Considered:**
    1.  *Stored Balances:* Creating a `balances` table in the database and updating it incrementally every time an expense or settlement is created or edited.
    2.  *Dynamic Ledger Queries [CHOSEN]:* Storing only transaction entries (expenses, splits, and settlements) and querying them dynamically on-the-fly to calculate net balances.
*   **Rationale:** Storing balances can lead to data synchronization bugs and "drift" if expenses are deleted or corrected. In contrast, dynamic calculations are always 100% correct, reflect the true state of the transactions, and automatically provide a full audit trail (ledger). This satisfies Rohan's request: "No magic numbers. I want to see exactly which expenses make that up."

---

## 4. Time-Based Group Memberships

*   **Options Considered:**
    1.  *Static Member Lists:* Group splits are distributed among all active members in the database.
    2.  *Date-Bounded Memberships [CHOSEN]:* Storing a join date (`joined_at`) and leave date (`left_at`) for each user in the `group_memberships` table.
*   **Rationale:** Flatmates move in and out at different times (Meera leaves end of March; Sam moves in mid-April). If we split March bills with Sam, or April bills with Meera, the balances will be incorrect. Checking the membership table for whether a member was active on the `expense_date` ensures that Sam does not pay for March electricity, and Meera does not pay for April rent.

---

## 5. Interactive Anomaly Ingestion Flow

*   **Options Considered:**
    1.  *Automatic Ingest (Silent Guessing):* Programmatically fixing errors on the fly (e.g. automatically converting USD or deleting duplicates) and importing. This violates the prompt: "A silent guess is a failing answer."
    2.  *Hard Rejection:* Crashing or rejecting the import file if any anomaly is found. This violates the prompt: "A crashed import is a failing answer."
    3.  *Two-Stage Interactive Resolver [CHOSEN]:* Parsing the CSV and writing it to a `DRAFT` state. All anomalies are logged and surfaced on an interactive dashboard in the UI. The user reviews each anomaly, selects their preferred resolution action (or accepts the auto-recommendation), and then clicks "Commit" to apply.
*   **Rationale:** This gives the user complete transparency and control. It directly fulfills Meera's request: "Clean up the duplicates — but I want to approve anything the app deletes or changes."

---

## 6. Self-Contained SVG Icons

*   **Options Considered:**
    1.  *Third-Party Libraries:* Installing `@heroicons/react` or `lucide-react`.
    2.  *Inline SVGs [CHOSEN]:* Handcrafting SVG graphics directly in the JSX code.
*   **Rationale:** Installing external UI packages can cause node_modules dependency bloat, NPM package version mismatches, and build failures. Inline SVGs are lightweight, load instantly, and make the React code fully self-contained.
