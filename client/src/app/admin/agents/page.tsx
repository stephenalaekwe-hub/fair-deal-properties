'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchApi } from '@/lib/api';

export default function AdminAgentsPage() {
  const [agents, setAgents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // New Agent Form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('AGENT');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const loadAgents = async () => {
    setLoading(true);
    const res = await fetchApi('/admin/agents');
    if (res.ok && res.data) {
      setAgents(res.data);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAgents();
  }, []);

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const res = await fetchApi('/admin/agents', {
      method: 'POST',
      body: JSON.stringify({ name, email, phone, role, password }),
    });

    if (res.ok) {
      setShowAddModal(false);
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      await loadAgents();
    } else {
      setError(res.error || 'Failed to create agent account.');
    }
    setSubmitting(false);
  };

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [resetAgent, setResetAgent] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resettingPwd, setResettingPwd] = useState(false);
  const [resetMsg, setResetMsg] = useState('');

  const handleDeleteAgent = async (agent: any) => {
    const confirmed = window.confirm(
      `Permanently delete ${agent.name} (${agent.email})?\n\nThey will immediately lose access to the portal and any assigned records will be unassigned.`
    );
    if (!confirmed) return;

    setDeletingId(agent.id);
    const res = await fetchApi(`/admin/agents/${encodeURIComponent(agent.id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      alert(res.error || 'Failed to delete agent account.');
    }
    await loadAgents();
    setDeletingId(null);
  };

  const handleToggleStatus = async (agent: any) => {
    setTogglingId(agent.id);
    const res = await fetchApi(`/admin/agents/${agent.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !agent.active }),
    });
    if (!res.ok) {
      alert(res.error || 'Failed to update agent account status.');
    }
    await loadAgents();
    setTogglingId(null);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetAgent || !newPassword.trim()) return;
    setResettingPwd(true);
    setResetMsg('');
    const res = await fetchApi(`/admin/agents/${encodeURIComponent(resetAgent.id)}/password`, {
      method: 'PATCH',
      body: JSON.stringify({
        password: newPassword.trim(),
        email: resetAgent.email,
      }),
    });
    setResettingPwd(false);
    if (res.ok) {
      setResetMsg('✓ Password updated successfully!');
      setTimeout(() => {
        setResetAgent(null);
        setNewPassword('');
        setResetMsg('');
      }, 1000);
    } else {
      alert(res.error || 'Failed to reset password.');
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--forest)' }}>
            Field & Transaction Agents
          </h1>
          <p style={{ color: '#64748b', fontSize: '14px', marginTop: '4px' }}>
            Manage staff credentials, allocate field inspection duties, and monitor workload distribution.
          </p>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          style={{
            padding: '10px 18px',
            background: 'var(--forest)',
            color: '#ffffff',
            border: 'none',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          + Add New Field Agent
        </button>
      </div>

      {/* ── Field Roster Summary Banner ── */}
      <div
        style={{
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: '8px',
          padding: '12px 18px',
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          fontSize: '12px',
          color: '#334155',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '16px' }}>🛡️</span>
          <span>
            <strong>Field Operations Roster:</strong> Authorized surveyors and advisors access their assigned pipeline via the{' '}
            <Link href="/agent/login" style={{ textDecoration: 'underline', color: 'var(--forest)', fontWeight: 700 }}>
              Field Agent Portal
            </Link>
            .
          </span>
        </div>
        <div style={{ fontSize: '11px', color: 'var(--forest)', fontWeight: 600 }}>
          ⚡ {agents.filter((a) => a.active).length} Active Specialists ({agents.length} Total)
        </div>
      </div>

      {loading ? (
        <div style={{ padding: '20px', color: '#64748b' }}>Loading agents register...</div>
      ) : (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '12px 16px' }}>Agent Name</th>
                  <th style={{ padding: '12px 16px' }}>Role</th>
                  <th style={{ padding: '12px 16px' }}>Contact Phone</th>
                  <th style={{ padding: '12px 16px' }}>Assigned Inspections</th>
                  <th style={{ padding: '12px 16px' }}>Assigned Listings</th>
                  <th style={{ padding: '12px 16px' }}>Account Status</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((ag) => (
                  <tr key={ag.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{ag.name}</div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{ag.email}</div>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span
                        style={{
                          background: ag.role === 'SUPER_ADMIN' ? '#fef3c7' : '#f1f5f9',
                          color: ag.role === 'SUPER_ADMIN' ? '#b45309' : '#334155',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          fontWeight: 700,
                          fontSize: '11px',
                        }}
                      >
                        {ag.role}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', color: '#334155' }}>
                      {ag.phone || 'N/A'}
                    </td>
                    <td style={{ padding: '14px 16px', fontWeight: 600, color: '#0284c7' }}>
                      {ag._count?.assignedInspections || 0} active
                    </td>
                    <td style={{ padding: '14px 16px', fontWeight: 600, color: 'var(--forest)' }}>
                      {ag._count?.assignedListings || 0} properties
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span
                        style={{
                          background: ag.active ? '#dcfce7' : '#fee2e2',
                          color: ag.active ? '#15803d' : '#991b1b',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          fontWeight: 600,
                          fontSize: '11px',
                        }}
                      >
                        {ag.active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center' }}>
                        <Link
                          href={`/admin/inspections?agentId=${encodeURIComponent(ag.id)}`}
                          style={{
                            padding: '6px 12px',
                            background: '#f1f5f9',
                            color: '#0f172a',
                            border: '1px solid #cbd5e1',
                            borderRadius: '4px',
                            fontSize: '12px',
                            fontWeight: 600,
                            textDecoration: 'none',
                          }}
                        >
                          View Pipeline
                        </Link>
                        <button
                          onClick={() => {
                            setResetAgent(ag);
                            setNewPassword('');
                            setResetMsg('');
                          }}
                          style={{
                            padding: '6px 10px',
                            background: '#fef3c7',
                            color: '#92400e',
                            border: '1px solid #fde68a',
                            borderRadius: '4px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          🔑 Reset Password
                        </button>
                        {ag.role !== 'SUPER_ADMIN' && (
                          <>
                            <button
                              onClick={() => handleToggleStatus(ag)}
                              disabled={togglingId === ag.id}
                              style={{
                                padding: '6px 12px',
                                background: ag.active ? '#fee2e2' : '#dcfce7',
                                color: ag.active ? '#991b1b' : '#15803d',
                                border: 'none',
                                borderRadius: '4px',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: togglingId === ag.id ? 'not-allowed' : 'pointer',
                                opacity: togglingId === ag.id ? 0.7 : 1,
                              }}
                            >
                              {togglingId === ag.id ? 'Updating...' : (ag.active ? 'Deactivate' : 'Activate')}
                            </button>
                            <button
                              onClick={() => handleDeleteAgent(ag)}
                              disabled={deletingId === ag.id}
                              style={{
                                padding: '6px 10px',
                                background: '#ffffff',
                                color: '#b91c1c',
                                border: '1px solid #fecaca',
                                borderRadius: '4px',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: deletingId === ag.id ? 'not-allowed' : 'pointer',
                                opacity: deletingId === ag.id ? 0.7 : 1,
                              }}
                            >
                              {deletingId === ag.id ? 'Deleting...' : 'Delete'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Add Agent Modal ── */}
      {showAddModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '10px',
              maxWidth: '480px',
              width: '100%',
              padding: '28px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--forest)' }}>
                Create New Agent Profile
              </h2>
              <button
                onClick={() => setShowAddModal(false)}
                style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            {error && (
              <div style={{ background: '#fef2f2', border: '1px solid #f87171', color: '#991b1b', padding: '10px', borderRadius: '6px', fontSize: '13px', marginBottom: '16px' }}>
                {error}
              </div>
            )}

            <form onSubmit={handleCreateAgent}>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="e.g. Stephen Alaekwe"
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Official Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="s.alaekwe@fdealproperties.com"
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+2349049924198"
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Role Permission
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                >
                  <option value="AGENT">Field Agent (Inspections & Leads)</option>
                  <option value="ADMIN">Administrator (Full Access)</option>
                </select>
              </div>

              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Initial Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Minimum 8 characters"
                  style={{ width: '100%', padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  style={{ padding: '10px 16px', background: '#f1f5f9', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    padding: '10px 20px',
                    background: 'var(--forest)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 600,
                    cursor: submitting ? 'not-allowed' : 'pointer',
                  }}
                >
                  {submitting ? 'Creating...' : 'Create Agent Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Reset Agent Password Modal ── */}
      {resetAgent && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '10px',
              maxWidth: '440px',
              width: '100%',
              padding: '28px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--forest)', margin: 0 }}>
                  Reset Account Password
                </h2>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
                  {resetAgent.name} ({resetAgent.email})
                </div>
              </div>
              <button
                onClick={() => setResetAgent(null)}
                style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>

            {resetMsg && (
              <div style={{ background: '#ecfdf5', border: '1px solid #10b981', color: '#065f46', padding: '10px 14px', borderRadius: '6px', fontSize: '13px', marginBottom: '16px' }}>
                {resetMsg}
              </div>
            )}

            <form onSubmit={handleResetPassword}>
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  New Password *
                </label>
                <input
                  type="text"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Enter new password (min 8 chars)"
                  style={{ width: '100%', padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button
                  type="button"
                  onClick={() => setResetAgent(null)}
                  style={{ padding: '10px 16px', background: '#f1f5f9', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingPwd}
                  style={{
                    padding: '10px 20px',
                    background: 'var(--forest)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: resettingPwd ? 'not-allowed' : 'pointer',
                  }}
                >
                  {resettingPwd ? 'Saving...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
