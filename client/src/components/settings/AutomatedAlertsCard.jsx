import React, { useState, useEffect } from 'react';
import { BellRing, Save, Send, Eye, RefreshCw } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../common/Toast';

export default function AutomatedAlertsCard() {
  const toast = useToast();
  const [config, setConfig] = useState({
    enabled: false,
    dailyHour: 9,
    warrantyDaysAhead: 30,
    recipientsBySite: { Baisgodam: '', Sitapura: '' },
    includeWarranty: true,
    includeOverdueMaintenance: true,
    includePendingTransfers: true,
    lastRunDate: null,
    lastRunStatus: null,
    lastRunSummary: null,
  });
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    api.getAlertConfig().then((res) => {
      if (res?.data) setConfig((prev) => ({ ...prev, ...res.data }));
    }).catch(() => {});
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api.updateAlertConfig(config);
      if (res?.data) setConfig(res.data);
      toast.success('Automated alert schedule saved!');
    } catch (err) {
      toast.error(err.message || 'Failed to save alert settings');
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    try {
      const res = await api.previewAlertDigest();
      setPreview(res?.data || null);
    } catch (err) {
      toast.error(err.message || 'Failed to load alert preview');
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    try {
      const res = await api.runAlertDigestNow(true);
      setPreview(res?.data || null);
      const cfgRes = await api.getAlertConfig();
      if (cfgRes?.data) setConfig(cfgRes.data);
      toast.success('Alert digest triggered! Check status below.');
    } catch (err) {
      toast.error(err.message || 'Failed to send digest');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="card" style={{ padding: '1.25rem', marginTop: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <BellRing size={18} color="var(--primary)" />
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>Automated Email Alert Digests</h3>
            <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Daily warranty expiry, overdue maintenance & pending transfer emails using your SMTP settings.
            </p>
          </div>
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(config.enabled)}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
          />
          <span>Enable Daily Auto-Digest</span>
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem', marginBottom: '0.9rem' }}>
        <div className="form-group">
          <label className="form-label">Baisgodam Recipients (comma-separated)</label>
          <input
            className="form-control"
            placeholder="admin@vitromed.co.in, it@vitromed.co.in"
            value={config.recipientsBySite?.Baisgodam || ''}
            onChange={(e) => setConfig({ ...config, recipientsBySite: { ...config.recipientsBySite, Baisgodam: e.target.value } })}
          />
        </div>
        <div className="form-group">
          <label className="form-label">Sitapura Recipients (comma-separated)</label>
          <input
            className="form-control"
            placeholder="sitapura-it@vitromed.co.in"
            value={config.recipientsBySite?.Sitapura || ''}
            onChange={(e) => setConfig({ ...config, recipientsBySite: { ...config.recipientsBySite, Sitapura: e.target.value } })}
          />
        </div>
        <div className="form-group">
          <label className="form-label">Daily Send Hour (0–23)</label>
          <input
            type="number"
            min={0}
            max={23}
            className="form-control"
            value={config.dailyHour}
            onChange={(e) => setConfig({ ...config, dailyHour: Number(e.target.value) })}
          />
        </div>
        <div className="form-group">
          <label className="form-label">Warranty Alert Window (Days)</label>
          <input
            type="number"
            min={1}
            max={180}
            className="form-control"
            value={config.warrantyDaysAhead}
            onChange={(e) => setConfig({ ...config, warrantyDaysAhead: Number(e.target.value) })}
          />
        </div>
      </div>

      <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.8rem', marginBottom: '1rem' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={Boolean(config.includeWarranty)} onChange={(e) => setConfig({ ...config, includeWarranty: e.target.checked })} />
          Expiring Warranties
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={Boolean(config.includeOverdueMaintenance)} onChange={(e) => setConfig({ ...config, includeOverdueMaintenance: e.target.checked })} />
          Overdue Maintenance
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={Boolean(config.includePendingTransfers)} onChange={(e) => setConfig({ ...config, includePendingTransfers: e.target.checked })} />
          Pending Transfers
        </label>
      </div>

      {config.lastRunSummary && (
        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', padding: '0.5rem 0.7rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface-raised)', marginBottom: '0.9rem' }}>
          Last run ({config.lastRunDate || 'N/A'} — <strong>{config.lastRunStatus}</strong>): {config.lastRunSummary}
        </div>
      )}

      {preview && (
        <div style={{ fontSize: '0.76rem', border: '1px solid var(--border-default)', borderRadius: '8px', padding: '0.75rem', marginBottom: '0.9rem', backgroundColor: 'var(--bg-surface-raised)' }}>
          <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
            Digest Results {preview.smtpConfigured ? '(SMTP Ready)' : '(SMTP Not Configured)'}
          </div>
          {(preview.results || []).map((r) => (
            <div key={r.site} style={{ padding: '0.2rem 0' }}>
              <strong>{r.site}:</strong> {r.totalAlerts} alert(s) [Warranty: {r.expiringWarranties}, Overdue Maint: {r.overdueMaintenance}, Transfers: {r.pendingTransfers}] — <em>{r.reason}</em>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
          <Save size={14} /> {saving ? 'Saving...' : 'Save Alert Schedule'}
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={handlePreview}>
          <Eye size={14} /> Preview Alerts
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={handleRunNow} disabled={running}>
          {running ? <RefreshCw size={14} className="spin" /> : <Send size={14} />} {running ? 'Sending...' : 'Send Digest Now'}
        </button>
      </div>
    </div>
  );
}
