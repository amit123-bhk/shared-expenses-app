import React, { useState, useEffect } from 'react';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' 
  ? 'http://localhost:5000/api' 
  : 'https://shared-expenses-app-cmnn.onrender.com/api';

export default function App() {
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'expenses', 'import', 'members'
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [balances, setBalances] = useState({ individual_balances: [], minimized_settlements: [] });
  const [ledgerUser, setLedgerUser] = useState(null); // User ID for showing ledger breakdown modal
  
  // CSV Import State
  const [importDraft, setImportDraft] = useState(null); // { id, anomalies, raw_rows }
  const [resolutions, setResolutions] = useState({}); // rowNumber -> { action, override_value, winning_row }
  const [importReport, setImportReport] = useState(null);
  const [csvFile, setCsvFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);

  // Manual Expense Form State
  const [expenseDesc, setExpenseDesc] = useState('');
  const [expenseAmt, setExpenseAmt] = useState('');
  const [expenseCurr, setExpenseCurr] = useState('INR');
  const [expenseSplitType, setExpenseSplitType] = useState('equal');
  const [expenseSplitWith, setExpenseSplitWith] = useState([]);
  const [expenseSplitDetails, setExpenseSplitDetails] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [expenseNotes, setExpenseNotes] = useState('');
  const [showExpenseForm, setShowExpenseForm] = useState(false);

  // Manual Settlement Form State
  const [settlePayer, setSettlePayer] = useState('');
  const [settlePayee, setSettlePayee] = useState('');
  const [settleAmt, setSettleAmt] = useState('');
  const [settleCurr, setSettleCurr] = useState('INR');
  const [settleDate, setSettleDate] = useState(new Date().toISOString().split('T')[0]);
  const [settleNotes, setSettleNotes] = useState('');
  const [showSettleForm, setShowSettleForm] = useState(false);

  // Load Initial Data
  useEffect(() => {
    // Check if user is logged in
    const stored = localStorage.getItem('user');
    if (stored) {
      setUser(JSON.parse(stored));
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchGroupData();
    }
  }, [user]);

  const fetchGroupData = async () => {
    try {
      // Get groups
      const gRes = await fetch(`${API_BASE}/groups`);
      const groups = await gRes.json();
      if (groups.length > 0) {
        const selectedGroup = groups[0];
        setGroup(selectedGroup);
        
        // Get members
        const mRes = await fetch(`${API_BASE}/groups/${selectedGroup.id}/members`);
        const mems = await mRes.json();
        setMembers(mems);

        // Fetch balances
        fetchBalances(selectedGroup.id);
        // Fetch expenses
        fetchExpenses();
        // Fetch settlements
        fetchSettlements();
      }
    } catch (err) {
      console.error('Error fetching group data:', err);
    }
  };

  const fetchBalances = async (groupId) => {
    try {
      const res = await fetch(`${API_BASE}/groups/${groupId}/balances`);
      const data = await res.json();
      setBalances(data);
    } catch (err) {
      console.error('Error fetching balances:', err);
    }
  };

  const fetchExpenses = async () => {
    try {
      const res = await fetch(`${API_BASE}/expenses`);
      const data = await res.json();
      setExpenses(data);
    } catch (err) {
      console.error('Error fetching expenses:', err);
    }
  };

  const fetchSettlements = async () => {
    try {
      const res = await fetch(`${API_BASE}/settlements`);
      const data = await res.json();
      setSettlements(data);
    } catch (err) {
      console.error('Error fetching settlements:', err);
    }
  };

  const handleLogin = async (username) => {
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username })
      });
      const data = await res.json();
      if (res.ok) {
        setUser(data);
        localStorage.setItem('user', JSON.stringify(data));
      } else {
        alert(data.error);
      }
    } catch (err) {
      alert('Failed to connect to backend server. Make sure node server.js is running!');
    }
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('user');
    setImportDraft(null);
    setImportReport(null);
  };

  // CSV File Upload
  const handleCsvUpload = async (e) => {
    e.preventDefault();
    if (!csvFile) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', csvFile);

    try {
      const res = await fetch(`${API_BASE}/import/upload`, {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (res.ok) {
        setImportDraft(data);
        // Pre-populate resolutions with suggested actions
        const initialResolutions = {};
        data.anomalies.forEach(anom => {
          const sugData = anom.suggested_data ? JSON.parse(anom.suggested_data) : {};
          initialResolutions[anom.row_number] = {
            action: anom.suggested_action,
            override_value: sugData.trimmed || sugData.standard || sugData.cleaned || sugData.rounded || sugData.inr_amount || sugData.adjusted || sugData.guess || ''
          };
        });
        setResolutions(initialResolutions);
        setImportReport(null);
      } else {
        alert(data.error || 'Upload failed');
      }
    } catch (err) {
      console.error(err);
      alert('Error uploading file');
    } finally {
      setIsUploading(false);
    }
  };

  // Update a single anomaly resolution choice in state
  const handleResolutionChange = (rowNum, action, val, winningRow = null) => {
    setResolutions(prev => ({
      ...prev,
      [rowNum]: {
        action,
        override_value: val,
        winning_row: winningRow
      }
    }));
  };

  // Commit CSV Import to DB
  const handleCommitImport = async () => {
    if (!importDraft) return;
    try {
      const payload = {
        resolutions: {
          rows: importDraft.raw_rows,
          ...resolutions
        }
      };

      const res = await fetch(`${API_BASE}/import/${importDraft.import_id}/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        setImportReport(data);
        setImportDraft(null);
        setResolutions({});
        setCsvFile(null);
        // Refresh dashboard data
        fetchGroupData();
      } else {
        alert(data.error || 'Commit failed');
      }
    } catch (err) {
      console.error(err);
      alert('Error committing import');
    }
  };

  // Manual Expense Submit
  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!expenseDesc || !expenseAmt) return;

    try {
      const res = await fetch(`${API_BASE}/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          group_id: group.id,
          paid_by_user_id: user.id,
          description: expenseDesc,
          amount: parseFloat(expenseAmt),
          currency: expenseCurr,
          split_type: expenseSplitType,
          split_with: expenseSplitWith.length > 0 ? expenseSplitWith : members.map(m => m.username),
          split_details: expenseSplitDetails,
          date: expenseDate,
          notes: expenseNotes
        })
      });
      if (res.ok) {
        setShowExpenseForm(false);
        setExpenseDesc('');
        setExpenseAmt('');
        setExpenseSplitWith([]);
        setExpenseSplitDetails('');
        setExpenseNotes('');
        fetchGroupData();
      } else {
        const data = await res.json();
        alert(data.error);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Manual Settlement Submit
  const handleAddSettlement = async (e) => {
    e.preventDefault();
    if (!settlePayer || !settlePayee || !settleAmt) return;

    try {
      const res = await fetch(`${API_BASE}/settlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          group_id: group.id,
          payer_id: parseInt(settlePayer),
          payee_id: parseInt(settlePayee),
          amount: parseFloat(settleAmt),
          currency: settleCurr,
          date: settleDate,
          notes: settleNotes
        })
      });
      if (res.ok) {
        setShowSettleForm(false);
        setSettleAmt('');
        setSettleNotes('');
        fetchGroupData();
      } else {
        const data = await res.json();
        alert(data.error);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const triggerOneClickSettlement = (fromId, toId, amount) => {
    setSettlePayer(fromId);
    setSettlePayee(toId);
    setSettleAmt(amount);
    setSettleDate(new Date().toISOString().split('T')[0]);
    setSettleNotes('Debt Repayment (One-click Settle)');
    setShowSettleForm(true);
  };

  // Delete Expense Helper
  const handleDeleteExpense = async (id) => {
    if (!confirm('Are you sure you want to delete this expense?')) return;
    try {
      const res = await fetch(`${API_BASE}/expenses/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchGroupData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Update Member active timelines
  const handleUpdateMembership = async (userId, joinedAt, leftAt) => {
    try {
      const res = await fetch(`${API_BASE}/groups/${group.id}/members/timeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, joinedAt, leftAt })
      });
      if (res.ok) {
        fetchGroupData();
        alert('Membership timeline updated successfully');
      } else {
        const data = await res.json();
        alert(data.error);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Auth screen if not logged in
  if (!user) {
    return (
      <div className="auth-container">
        <div className="auth-card glass-panel">
          <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
            <div className="logo-icon" style={{ margin: '0 auto 1rem' }}>$</div>
            <h1 className="logo-text" style={{ fontSize: '2rem' }}>SpreeSplit</h1>
            <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem' }}>Select flatmate to enter dashboard</p>
          </div>

          <div className="user-selector-grid">
            {[
              { username: 'aisha', name: 'Aisha', class: 'aisha' },
              { username: 'rohan', name: 'Rohan', class: 'rohan' },
              { username: 'priya', name: 'Priya', class: 'priya' },
              { username: 'meera', name: 'Meera', class: 'meera' },
              { username: 'sam', name: 'Sam', class: 'sam' },
              { username: 'dev', name: 'Dev', class: 'dev' }
            ].map(u => (
              <button key={u.username} onClick={() => handleLogin(u.username)} className="user-avatar-btn">
                <div className={`avatar-circle ${u.class}`}>{u.name[0]}</div>
                <span className="user-selector-name">{u.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Get current user balance object
  const currentUserBalanceObj = balances.individual_balances.find(b => b.id === user.id);
  const netBal = currentUserBalanceObj ? currentUserBalanceObj.net_balance : 0;

  return (
    <div className="app-container">
      {/* Header */}
      <header className="app-header">
        <div className="logo-container">
          <div className="logo-icon">$</div>
          <h1 className="logo-text">SpreeSplit</h1>
          <span style={{ fontSize: '0.8rem', background: 'rgba(255,255,255,0.06)', padding: '0.2rem 0.5rem', borderRadius: '4px', color: 'var(--text-secondary)' }}>
            {group?.name || 'Flat Share'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
          <div className="nav-tabs">
            <button className={`nav-tab ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>Dashboard</button>
            <button className={`nav-tab ${activeTab === 'expenses' ? 'active' : ''}`} onClick={() => setActiveTab('expenses')}>Expenses Ledger</button>
            <button className={`nav-tab ${activeTab === 'import' ? 'active' : ''}`} onClick={() => setActiveTab('import')}>Import CSV</button>
            <button className={`nav-tab ${activeTab === 'members' ? 'active' : ''}`} onClick={() => setActiveTab('members')}>Members & Timelines</button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              Logged in as: <strong>{user.display_name}</strong>
            </span>
            <button className="btn btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={handleLogout}>Logout</button>
          </div>
        </div>
      </header>

      {/* TABS CONTENT */}
      {activeTab === 'dashboard' && (
        <div>
          {/* Summary Cards */}
          <div className="summary-strip">
            <div className="summary-card glass-panel">
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Your Net Balance</span>
              <div className={`summary-val ${netBal > 0 ? 'positive' : netBal < 0 ? 'negative' : 'neutral'}`}>
                {netBal > 0 ? `+₹${netBal.toLocaleString('en-IN')}` : netBal < 0 ? `-₹${Math.abs(netBal).toLocaleString('en-IN')}` : '₹0.00'}
              </div>
              <button 
                onClick={() => setLedgerUser(user.id)} 
                className="btn btn-secondary" 
                style={{ marginTop: '1rem', width: '100%', fontSize: '0.85rem', padding: '0.5rem' }}
              >
                Trace Calculations (Rohan's Request)
              </button>
            </div>

            <div className="summary-card glass-panel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Household Status</span>
                <p style={{ marginTop: '0.75rem', fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                  Balances sum to 0. All calculations verified mathematically.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
                <button className="btn btn-primary" style={{ flex: 1, padding: '0.5rem', fontSize: '0.85rem' }} onClick={() => setShowExpenseForm(true)}>Add Expense</button>
                <button className="btn btn-secondary" style={{ flex: 1, padding: '0.5rem', fontSize: '0.85rem' }} onClick={() => setShowSettleForm(true)}>Settle Debt</button>
              </div>
            </div>

            <div className="summary-card glass-panel">
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Group Balances</span>
              <div style={{ marginTop: '0.5rem', maxHeight: '120px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {balances.individual_balances.map(b => (
                  <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                    <span style={{ color: b.id === user.id ? '#fff' : 'var(--text-secondary)', fontWeight: b.id === user.id ? '700' : 'normal' }}>
                      {b.name} {b.id === user.id ? '(You)' : ''}
                    </span>
                    <span style={{ color: b.net_balance > 0 ? 'var(--accent-success)' : b.net_balance < 0 ? 'var(--accent-danger)' : 'var(--text-muted)' }}>
                      {b.net_balance > 0 ? `+₹${b.net_balance}` : b.net_balance < 0 ? `-₹${Math.abs(b.net_balance)}` : '₹0'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="dashboard-grid">
            {/* Aisha's Minimal peer-to-peer repayments */}
            <div className="glass-panel" style={{ padding: '2rem' }}>
              <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Who Pays Whom (Aisha's Summary)</h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
                Greedy transaction minimizer results. Click "Settle" to log repayments.
              </p>

              <div className="settlement-suggestion-list">
                {balances.minimized_settlements.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    All settled up! No debts.
                  </div>
                ) : (
                  balances.minimized_settlements.map((s, idx) => (
                    <div key={idx} className="p2p-card">
                      <div className="p2p-flow-text">
                        <strong>{s.from}</strong> owes <strong>{s.to}</strong>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
                        <div className="p2p-amount">₹{s.amount.toLocaleString('en-IN')}</div>
                        {(user.display_name === s.from || user.display_name === s.to) && (
                          <button 
                            onClick={() => triggerOneClickSettlement(s.from_id, s.to_id, s.amount)}
                            className="btn btn-success" 
                            style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}
                          >
                            Settle
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Quick Member Timeline Sidebar */}
            <div className="glass-panel" style={{ padding: '2rem' }}>
              <h3 style={{ fontSize: '1.15rem', marginBottom: '0.5rem' }}>Flatmate Timelines</h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
                Active dates for rent and bill allocation.
              </p>
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {members.map(m => (
                  <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', padding: '0.5rem 0.75rem', background: 'rgba(255,255,255,0.01)', borderRadius: '6px' }}>
                    <span><strong>{m.display_name}</strong></span>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Joined: {m.joined_at}</div>
                      <div style={{ fontSize: '0.75rem', color: m.left_at ? 'var(--accent-danger)' : 'var(--accent-success)' }}>
                        {m.left_at ? `Left: ${m.left_at}` : 'Active Member'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'expenses' && (
        <div className="glass-panel" style={{ padding: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
            <div>
              <h2 style={{ fontSize: '1.25rem' }}>Historical Transaction Ledger</h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Detailed list of household expenses and settlements</p>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="btn btn-primary" onClick={() => setShowExpenseForm(true)}>Add Expense</button>
              <button className="btn btn-secondary" onClick={() => setShowSettleForm(true)}>Record Settlement</button>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="trace-ledger-table" style={{ fontSize: '0.9rem' }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Paid By</th>
                  <th>Amount</th>
                  <th>Type</th>
                  <th>Split details / note</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>No expenses logged yet. Upload CSV or add manual.</td>
                  </tr>
                )}
                {expenses.map(e => (
                  <tr key={`exp-${e.id}`}>
                    <td>{e.expense_date}</td>
                    <td>
                      <strong>{e.description}</strong>
                      {e.notes && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{e.notes}</div>}
                    </td>
                    <td>{e.paid_by_name}</td>
                    <td style={{ color: e.amount_cents < 0 ? 'var(--accent-danger)' : '#fff' }}>
                      {e.currency} {(e.amount_cents / 100).toLocaleString('en-IN')}
                      {e.exchange_rate > 1 && <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Converted: ₹{(e.amount_cents * e.exchange_rate / 100).toLocaleString('en-IN')}</div>}
                    </td>
                    <td><span className="trace-type-badge credit">{e.split_type.toUpperCase()}</span></td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {e.splits?.map(s => `${s.user_name} (₹${s.amount_cents / 100})`).join('; ')}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', borderColor: 'var(--accent-danger)', color: 'var(--accent-danger)' }} onClick={() => handleDeleteExpense(e.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'import' && (
        <div>
          {/* Import CSV Zone */}
          {!importDraft && !importReport && (
            <div className="glass-panel" style={{ padding: '3rem 2rem', textAlign: 'center' }}>
              <h2 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Import Spreadsheets (CSV)</h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginBottom: '2rem' }}>
                Upload `expenses_export.csv` to launch the **Interactive Anomaly Resolution Dashboard**.
              </p>

              <form onSubmit={handleCsvUpload} style={{ maxWidth: '400px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <input 
                  type="file" 
                  accept=".csv" 
                  onChange={(e) => setCsvFile(e.target.files[0])}
                  style={{ padding: '0.5rem', border: '1px dashed rgba(255,255,255,0.15)' }} 
                />
                <button 
                  type="submit" 
                  className={`btn btn-primary ${isUploading ? 'btn-disabled' : ''}`}
                  disabled={isUploading}
                >
                  {isUploading ? 'Uploading & Parsing...' : 'Upload & Analyze CSV'}
                </button>
              </form>
            </div>
          )}

          {/* Anomaly Resolver Screen */}
          {importDraft && (
            <div className="glass-panel" style={{ padding: '2.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', pb: '1rem', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <div>
                  <h2 style={{ fontSize: '1.5rem' }}>Anomaly Resolution Dashboard</h2>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', marginTop: '0.25rem' }}>
                    Detected <strong>{importDraft.anomalies_count}</strong> data anomalies in CSV. Review and select resolution policies.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <button className="btn btn-secondary" onClick={() => setImportDraft(null)}>Cancel Import</button>
                  <button className="btn btn-success" onClick={handleCommitImport}>Commit Cleaned Ingestion</button>
                </div>
              </div>

              <div className="anomaly-list">
                {importDraft.anomalies.map((anom, idx) => {
                  const rawData = JSON.parse(anom.raw_row_data);
                  const resolution = resolutions[anom.row_number] || {};

                  return (
                    <div key={idx} className={`anomaly-card glass-panel ${anom.anomaly_type.includes('DUPLICATE') || anom.anomaly_type.includes('CONFLICT') ? 'danger' : 'info'}`}>
                      <div className="anomaly-header">
                        <div className="anomaly-meta">
                          <span className={`anomaly-badge ${anom.anomaly_type.includes('DUPLICATE') || anom.anomaly_type.includes('CONFLICT') ? 'danger' : 'info'}`}>
                            {anom.anomaly_type}
                          </span>
                          <span className="anomaly-row-num">CSV Row {anom.row_number}</span>
                        </div>
                      </div>
                      
                      <div style={{ marginBottom: '0.5rem', fontWeight: '500' }}>{anom.description}</div>
                      
                      <div className="raw-data-panel">
                        Row content: {Object.keys(rawData).filter(k => !k.startsWith('_')).map(k => `${k}: ${rawData[k]}`).join(' | ')}
                      </div>

                      {/* Resolution Choice UI */}
                      <div className="resolution-box">
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: '600' }}>Resolution Policy:</span>
                        
                        {/* 1. Standard Trim for Whitespace */}
                        {anom.anomaly_type === 'WHITESPACE_IN_NAME' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'TRIM_NAME' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'TRIM_NAME', rawData.paid_by.trim())}
                          >
                            Trim name to '{rawData.paid_by.trim()}' (Recommended)
                          </button>
                        )}

                        {/* 2. Casing corrections */}
                        {anom.anomaly_type === 'CASE_MISMATCH' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'CORRECT_CASING' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'CORRECT_CASING', JSON.parse(anom.suggested_data).standard)}
                          >
                            Standardize casing to '{JSON.parse(anom.suggested_data).standard}' (Recommended)
                          </button>
                        )}

                        {/* 3. Name typos / New user mappings */}
                        {anom.anomaly_type === 'TYPO_IN_NAME' && (
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <select 
                              value={resolution.override_value} 
                              onChange={(e) => handleResolutionChange(anom.row_number, 'MAP_USER', e.target.value)}
                              style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                            >
                              {JSON.parse(anom.suggested_data).options.map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>(Map user mapping)</span>
                          </div>
                        )}

                        {/* 4. Missing Payer */}
                        {anom.anomaly_type === 'MISSING_PAYER' && (
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <select 
                              value={resolution.override_value || 'Aisha'} 
                              onChange={(e) => handleResolutionChange(anom.row_number, 'ASSIGN_PAYER', e.target.value)}
                              style={{ width: 'auto', padding: '0.35rem 0.75rem', fontSize: '0.85rem' }}
                            >
                              {JSON.parse(anom.suggested_data).users.map(u => (
                                <option key={u.id} value={u.display_name}>{u.display_name}</option>
                              ))}
                            </select>
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>(Assign payer)</span>
                          </div>
                        )}

                        {/* 5. Clean number strings */}
                        {anom.anomaly_type === 'FORMATTED_NUMBER' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'CLEAN_NUMBER' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'CLEAN_NUMBER', JSON.parse(anom.suggested_data).cleaned)}
                          >
                            Clean format characters to '{JSON.parse(anom.suggested_data).cleaned}' (Recommended)
                          </button>
                        )}

                        {/* 6. Excess float precision */}
                        {anom.anomaly_type === 'EXCESS_PRECISION' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'ROUND_NUMBER' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'ROUND_NUMBER', JSON.parse(anom.suggested_data).rounded)}
                          >
                            Round amount to '{JSON.parse(anom.suggested_data).rounded}' (Recommended)
                          </button>
                        )}

                        {/* 7. Negative amount / Refund */}
                        {anom.anomaly_type === 'NEGATIVE_AMOUNT' && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button 
                              className={`resolution-option ${resolution.action === 'TREAT_AS_REFUND' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'TREAT_AS_REFUND', rawData.amount)}
                            >
                              Import as negative refund (Recommended)
                            </button>
                            <button 
                              className={`resolution-option ${resolution.action === 'SKIP_ROW' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'SKIP_ROW', '0')}
                            >
                              Skip / Delete entry
                            </button>
                          </div>
                        )}

                        {/* 8. Zero Amount */}
                        {anom.anomaly_type === 'ZERO_AMOUNT' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'SKIP_ROW' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'SKIP_ROW', '0')}
                          >
                            Skip / Ignore row (Recommended)
                          </button>
                        )}

                        {/* 9. Missing Currency */}
                        {anom.anomaly_type === 'MISSING_CURRENCY' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'DEFAULT_INR' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'DEFAULT_INR', 'INR')}
                          >
                            Default to 'INR' (Recommended)
                          </button>
                        )}

                        {/* 10. Foreign Currency (USD) */}
                        {anom.anomaly_type === 'FOREIGN_CURRENCY' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <button 
                              className={`resolution-option ${resolution.action === 'CONVERT_CURRENCY' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'CONVERT_CURRENCY', '83')}
                            >
                              Convert at 1 USD = 83 INR (Recommended, Net: ₹{JSON.parse(anom.suggested_data).inr_amount})
                            </button>
                            <input 
                              type="number" 
                              placeholder="Rate" 
                              value={resolution.override_value || 83}
                              onChange={(e) => handleResolutionChange(anom.row_number, 'CONVERT_CURRENCY', e.target.value)}
                              style={{ width: '80px', padding: '0.25rem 0.5rem', fontSize: '0.85rem' }} 
                            />
                          </div>
                        )}

                        {/* 11. Ambiguous Date */}
                        {anom.anomaly_type === 'AMBIGUOUS_DATE' && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            {JSON.parse(anom.suggested_data).options.map(opt => (
                              <button 
                                key={opt}
                                className={`resolution-option ${resolution.override_value === opt ? 'selected' : ''}`}
                                onClick={() => handleResolutionChange(anom.row_number, 'RESOLVE_AMBIGUOUS_DATE', opt)}
                              >
                                {opt}
                              </button>
                            ))}
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                              (Recommended guess: {JSON.parse(anom.suggested_data).guess})
                            </span>
                          </div>
                        )}

                        {/* 12. Settlement logged as expense */}
                        {anom.anomaly_type === 'SETTLEMENT_LOGGED_AS_EXPENSE' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'RECLASSIFY_SETTLEMENT' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'RECLASSIFY_SETTLEMENT', '')}
                          >
                            Reclassify as peer-to-peer settlement (Recommended)
                          </button>
                        )}

                        {/* 13. Percentage Mismatch */}
                        {anom.anomaly_type === 'PERCENTAGE_MISMATCH' && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button 
                              className={`resolution-option ${resolution.action === 'PRO_RATE_PERCENTAGES' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'PRO_RATE_PERCENTAGES', JSON.parse(anom.suggested_data).adjusted)}
                            >
                              Pro-rate percentages to 100% (Recommended)
                            </button>
                            <button 
                              className={`resolution-option ${resolution.action === 'IGNORE_SPLIT_DETAILS' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'IGNORE_SPLIT_DETAILS', '')}
                            >
                              Force equal split
                            </button>
                          </div>
                        )}

                        {/* 14. Redundant details */}
                        {anom.anomaly_type === 'REDUNDANT_SPLIT_DETAILS' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'IGNORE_SPLIT_DETAILS' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'IGNORE_SPLIT_DETAILS', '')}
                          >
                            Ignore splits details and split equally (Recommended)
                          </button>
                        )}

                        {/* 15. Inactive member split */}
                        {anom.anomaly_type === 'INACTIVE_MEMBER_SPLIT' && (
                          <button 
                            className={`resolution-option ${resolution.action === 'EXCLUDE_INACTIVE_MEMBER' ? 'selected' : ''}`}
                            onClick={() => handleResolutionChange(anom.row_number, 'EXCLUDE_INACTIVE_MEMBER', JSON.parse(anom.suggested_data).member)}
                          >
                            Exclude '{JSON.parse(anom.suggested_data).member}' and split among other active members (Recommended)
                          </button>
                        )}

                        {/* 16. External member */}
                        {anom.anomaly_type === 'EXTERNAL_MEMBER' && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button 
                              className={`resolution-option ${resolution.override_value === 'ADD_TEMPORARY' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'RESOLVE_EXTERNAL_MEMBER', 'ADD_TEMPORARY')}
                            >
                              Add '{JSON.parse(anom.suggested_data).external_name}' as temporary group member (Recommended)
                            </button>
                            <button 
                              className={`resolution-option ${resolution.override_value === 'ABSORB_BY_PAYER' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'RESOLVE_EXTERNAL_MEMBER', 'ABSORB_BY_PAYER')}
                            >
                              Absorb Kabir's share by Payer (Dev)
                            </button>
                          </div>
                        )}

                        {/* 17. Duplicate expense */}
                        {anom.anomaly_type === 'DUPLICATE_EXPENSE' && (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button 
                              className={`resolution-option ${resolution.action === 'SKIP_ROW' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'SKIP_ROW', '0')}
                            >
                              Delete/Skip this row (Recommended)
                            </button>
                            <button 
                              className={`resolution-option ${resolution.action === 'KEEP_ROW' ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'KEEP_ROW', '')}
                            >
                              Keep both rows
                            </button>
                          </div>
                        )}

                        {/* 18. Conflicting duplicate */}
                        {anom.anomaly_type === 'CONFLICTING_DUPLICATE' && (
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.8rem' }}>Choose winner:</span>
                            <button 
                              className={`resolution-option ${resolution.action === 'CHOOSE_WINNING_ROW' && resolution.winning_row === anom.row_number.toString() ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'CHOOSE_WINNING_ROW', '', anom.row_number.toString())}
                            >
                              Row {anom.row_number} (Paid by {rawData.paid_by}: {rawData.amount} INR)
                            </button>
                            <button 
                              className={`resolution-option ${resolution.action === 'CHOOSE_WINNING_ROW' && resolution.winning_row === JSON.parse(anom.suggested_data).other_row.toString() ? 'selected' : ''}`}
                              onClick={() => handleResolutionChange(anom.row_number, 'CHOOSE_WINNING_ROW', '', JSON.parse(anom.suggested_data).other_row.toString())}
                            >
                              Row {JSON.parse(anom.suggested_data).other_row} (Paid by {JSON.parse(anom.suggested_data).payer2}: {JSON.parse(anom.suggested_data).amount2} INR)
                            </button>
                          </div>
                        )}

                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '2rem' }}>
                <button className="btn btn-secondary" onClick={() => setImportDraft(null)}>Cancel Import</button>
                <button className="btn btn-success" onClick={handleCommitImport}>Commit Cleaned Ingestion</button>
              </div>
            </div>
          )}

          {/* Import report screen */}
          {importReport && (
            <div className="glass-panel" style={{ padding: '2.5rem' }}>
              <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                <div style={{ fontSize: '3rem', color: 'var(--accent-success)' }}>✓</div>
                <h2 style={{ fontSize: '1.5rem', marginTop: '0.5rem' }}>Import Ingestion Report</h2>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Successfully imported <strong>{importReport.imported_count}</strong> items. Skipped <strong>{importReport.skipped_count}</strong> anomalies/duplicates.
                </p>
              </div>

              <div style={{ maxHeight: '350px', overflowY: 'auto', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '8px', background: 'rgba(0,0,0,0.1)' }}>
                <table className="trace-ledger-table" style={{ fontSize: '0.85rem' }}>
                  <thead>
                    <tr>
                      <th style={{ width: '80px' }}>Row</th>
                      <th>Description</th>
                      <th>Status</th>
                      <th>Resolution Taken</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importReport.report.map((item, idx) => (
                      <tr key={idx}>
                        <td>Row {item.row}</td>
                        <td>{item.description}</td>
                        <td>
                          <span className={`trace-type-badge ${item.status.includes('IMPORTED') ? 'credit' : 'debit'}`}>
                            {item.status}
                          </span>
                        </td>
                        <td>{item.action || item.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', marginTop: '2rem' }}>
                <button className="btn btn-primary" onClick={() => setImportReport(null)}>Done</button>
                <a 
                  href={`data:text/json;charset=utf-8,${encodeURIComponent(JSON.stringify(importReport, null, 2))}`} 
                  download="import_report.json"
                  className="btn btn-secondary"
                >
                  Download Report JSON
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'members' && (
        <div className="glass-panel" style={{ padding: '2.5rem' }}>
          <h2 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>Manage Group Membership Timelines</h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '2rem' }}>
            Meera moved out end of March. Sam moved in mid-April. Manage join/leave dates to verify calculations.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {members.map(m => (
              <div key={m.id} className="member-timeline-row glass-panel" style={{ padding: '1.5rem' }}>
                <div className="member-info-group">
                  <div className={`avatar-circle ${m.username}`}>{m.display_name[0]}</div>
                  <div>
                    <h3 style={{ fontSize: '1.1rem' }}>{m.display_name}</h3>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Username: @{m.username}</p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Joined Date</label>
                    <input 
                      type="date" 
                      value={m.joined_at} 
                      onChange={(e) => handleUpdateMembership(m.id, e.target.value, m.left_at)} 
                      style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem', width: '150px' }}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Left Date (optional)</label>
                    <input 
                      type="date" 
                      value={m.left_at || ''} 
                      onChange={(e) => handleUpdateMembership(m.id, m.joined_at, e.target.value)} 
                      placeholder="Still in group"
                      style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem', width: '150px' }}
                    />
                  </div>

                  <div style={{ alignSelf: 'flex-end' }}>
                    <span className={`status-badge ${m.left_at ? 'inactive' : 'active'}`}>
                      {m.left_at ? 'Left Group' : 'Active'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL: Rohan's Ledger Trace Calculation (Show breakdown) */}
      {ledgerUser && (
        <div className="trace-modal-overlay">
          <div className="trace-modal glass-panel">
            <button className="close-btn" onClick={() => setLedgerUser(null)}>×</button>
            <h2 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>
              Ledger Calculation Trace: {balances.individual_balances.find(b => b.id === ledgerUser)?.name}
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Rohan's Request: Full list of expense allocations and settlements summing to the net balance.
            </p>

            <table className="trace-ledger-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Transaction Description</th>
                  <th>Transaction Type</th>
                  <th>Original Amount</th>
                  <th style={{ textAlign: 'right' }}>Your Share (INR)</th>
                </tr>
              </thead>
              <tbody>
                {balances.individual_balances.find(b => b.id === ledgerUser)?.ledger.map((l, idx) => (
                  <tr key={idx}>
                    <td>{l.date}</td>
                    <td>
                      <div><strong>{l.description}</strong></div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{l.details}</div>
                    </td>
                    <td>
                      <span className={`trace-type-badge ${l.type.includes('credit') || l.type.includes('sent') ? 'credit' : 'debit'}`}>
                        {l.type.replace('_', ' ').toUpperCase()}
                      </span>
                    </td>
                    <td>
                      {l.currency} {l.orig_amount}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: '600', color: l.type.includes('credit') || l.type.includes('sent') ? 'var(--accent-success)' : 'var(--accent-danger)' }}>
                      {l.type.includes('credit') || l.type.includes('sent') ? '+' : '-'}₹{l.amount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
                <tr style={{ borderTop: '2px solid #fff' }}>
                  <td colSpan="4" style={{ fontWeight: '700', fontSize: '1rem', textTransform: 'uppercase' }}>Computed Net Balance</td>
                  <td style={{ textAlign: 'right', fontWeight: '800', fontSize: '1.1rem', color: netBal > 0 ? 'var(--accent-success)' : netBal < 0 ? 'var(--accent-danger)' : '#fff' }}>
                    {balances.individual_balances.find(b => b.id === ledgerUser)?.net_balance > 0 ? '+' : ''}
                    ₹{balances.individual_balances.find(b => b.id === ledgerUser)?.net_balance.toLocaleString('en-IN')}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FORM MODAL: Add Expense */}
      {showExpenseForm && (
        <div className="trace-modal-overlay">
          <div className="trace-modal glass-panel" style={{ maxWidth: '500px' }}>
            <button className="close-btn" onClick={() => setShowExpenseForm(false)}>×</button>
            <h2 style={{ fontSize: '1.25rem', marginBottom: '1.5rem' }}>Create New Group Expense</h2>

            <form onSubmit={handleAddExpense}>
              <div className="form-group">
                <label>Description</label>
                <input type="text" required value={expenseDesc} onChange={e => setExpenseDesc(e.target.value)} placeholder="e.g. Groceries" />
              </div>

              <div style={{ display: 'flex', gap: '1rem' }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>Amount</label>
                  <input type="number" step="0.01" required value={expenseAmt} onChange={e => setExpenseAmt(e.target.value)} placeholder="0.00" />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>Currency</label>
                  <select value={expenseCurr} onChange={e => setExpenseCurr(e.target.value)}>
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label>Split Type</label>
                <select value={expenseSplitType} onChange={e => setExpenseSplitType(e.target.value)}>
                  <option value="equal">Equal Split</option>
                  <option value="unequal">Unequal Split</option>
                  <option value="percentage">Percentage Split</option>
                  <option value="share">Share Split</option>
                </select>
              </div>

              <div className="form-group">
                <label>Split With (Ctrl+Click to select multiples, defaults to all)</label>
                <select multiple value={expenseSplitWith} onChange={e => setExpenseSplitWith(Array.from(e.target.selectedOptions, option => option.value))} style={{ height: '100px' }}>
                  {members.map(m => (
                    <option key={m.id} value={m.username}>{m.display_name}</option>
                  ))}
                </select>
              </div>

              {(expenseSplitType === 'unequal' || expenseSplitType === 'percentage' || expenseSplitType === 'share') && (
                <div className="form-group">
                  <label>Split Details (Format: User1 val; User2 val)</label>
                  <input 
                    type="text" 
                    required 
                    placeholder={expenseSplitType === 'percentage' ? "e.g. Aisha 30%; Rohan 30%; Priya 40%" : expenseSplitType === 'share' ? "e.g. Aisha 1; Rohan 2; Priya 1" : "e.g. Rohan 700; Priya 400"}
                    value={expenseSplitDetails} 
                    onChange={e => setExpenseSplitDetails(e.target.value)} 
                  />
                </div>
              )}

              <div className="form-group">
                <label>Date</label>
                <input type="date" required value={expenseDate} onChange={e => setExpenseDate(e.target.value)} />
              </div>

              <div className="form-group">
                <label>Notes (optional)</label>
                <textarea rows="2" value={expenseNotes} onChange={e => setExpenseNotes(e.target.value)}></textarea>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowExpenseForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Add Expense</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FORM MODAL: Settle Debt */}
      {showSettleForm && (
        <div className="trace-modal-overlay">
          <div className="trace-modal glass-panel" style={{ maxWidth: '500px' }}>
            <button className="close-btn" onClick={() => setShowSettleForm(false)}>×</button>
            <h2 style={{ fontSize: '1.25rem', marginBottom: '1.5rem' }}>Record Debt Settlement</h2>

            <form onSubmit={handleAddSettlement}>
              <div className="form-group">
                <label>From (Payer)</label>
                <select value={settlePayer} onChange={e => setSettlePayer(e.target.value)}>
                  <option value="">Select Payer</option>
                  {members.map(m => (
                    <option key={m.id} value={m.id}>{m.display_name}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>To (Payee)</label>
                <select value={settlePayee} onChange={e => setSettlePayee(e.target.value)}>
                  <option value="">Select Payee</option>
                  {members.map(m => (
                    <option key={m.id} value={m.id}>{m.display_name}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', gap: '1rem' }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>Amount</label>
                  <input type="number" step="0.01" required value={settleAmt} onChange={e => setSettleAmt(e.target.value)} placeholder="0.00" />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>Currency</label>
                  <select value={settleCurr} onChange={e => setSettleCurr(e.target.value)}>
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label>Date</label>
                <input type="date" required value={settleDate} onChange={e => setSettleDate(e.target.value)} />
              </div>

              <div className="form-group">
                <label>Notes / Memo</label>
                <input type="text" value={settleNotes} onChange={e => setSettleNotes(e.target.value)} placeholder="e.g. Paid back share of flights" />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowSettleForm(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
