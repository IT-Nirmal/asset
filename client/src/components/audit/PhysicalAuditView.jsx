import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  QrCode,
  Camera,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  RefreshCw,
  Search,
  MapPin,
} from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../common/Toast';

const AUDIT_BADGES = {
  Verified: { bg: 'var(--status-available-bg)', color: 'var(--status-available-text)', border: 'var(--status-available-border)' },
  'Location Mismatch': { bg: 'var(--status-pending-bg)', color: 'var(--status-pending-text)', border: 'var(--status-pending-border)' },
  'User Mismatch': { bg: 'var(--status-pending-bg)', color: 'var(--status-pending-text)', border: 'var(--status-pending-border)' },
  Damaged: { bg: 'var(--status-lost-bg)', color: 'var(--status-lost-text)', border: 'var(--status-lost-border)' },
  Missing: { bg: 'var(--status-lost-bg)', color: 'var(--status-lost-text)', border: 'var(--status-lost-border)' },
  Unverified: { bg: 'var(--bg-surface-elevated)', color: 'var(--text-muted)', border: 'var(--border-default)' },
};

export default function PhysicalAuditView() {
  const toast = useToast();
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [summary, setSummary] = useState({ total: 0, verified: 0, mismatch: 0, missing: 0, damaged: 0, unverified: 0, completionPct: 0 });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scanInput, setScanInput] = useState('');
  const [scannedLocation, setScannedLocation] = useState('');
  const [scanNotes, setScanNotes] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadAudit = async () => {
    setLoading(true);
    try {
      const res = await api.getPhysicalAuditSummary();
      setSummary(res?.summary || summary);
      setItems(res?.data || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load physical audit data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit();
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCameraScan = async () => {
    if (!('BarcodeDetector' in window)) {
      toast.info('Camera QR scanner is not supported in this browser. Use a USB scanner or type the asset tag/serial.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          const detector = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'ean_13'] });
          const scanLoop = async () => {
            if (!streamRef.current || !videoRef.current) return;
            try {
              const codes = await detector.detect(videoRef.current);
              if (codes.length > 0) {
                const raw = codes[0].rawValue || '';
                const extracted = raw.includes('AST-') ? raw.match(/AST-[A-Z0-9-]+/i)?.[0] || raw : raw;
                setScanInput(extracted.trim());
                stopCamera();
                toast.success(`Scanned: ${extracted.trim()}`);
                return;
              }
            } catch {}
            requestAnimationFrame(scanLoop);
          };
          requestAnimationFrame(scanLoop);
        }
      }, 150);
    } catch (err) {
      toast.error(`Camera error: ${err.message}`);
    }
  };

  const markAsset = async ({ assetId = null, assetTag = '', status = 'Verified' }) => {
    const tag = (assetTag || scanInput).trim();
    if (!assetId && !tag) {
      toast.error('Enter or scan an Asset Tag / Serial Number first.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.verifyPhysicalAuditAsset({
        assetId,
        assetTag: tag,
        status,
        scannedLocation,
        notes: scanNotes,
      });
      toast.success(res?.message || `Marked as ${status}`);
      if (!assetId) setScanInput('');
      setScanNotes('');
      await loadAudit();
    } catch (err) {
      toast.error(err.message || 'Verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  const exportDiscrepancyExcel = () => {
    const rows = items.map((item) => ({
      Plant: item.site,
      Entity: item.plant,
      'Asset Tag': item.assetNo,
      'Serial No.': item.sr,
      Type: item.deviceType,
      'Make / Model': `${item.make} ${item.model}`.trim(),
      Department: item.department,
      Custodian: item.userName,
      Location: item.floorCabin,
      'Asset Status': item.status,
      'Audit Status': item.auditStatus,
      'Scanned Location': item.lastAudit?.scannedLocation || '',
      'Verified By': item.lastAudit?.verifiedBy || '',
      'Verified At': item.lastAudit?.verifiedAt ? new Date(item.lastAudit.verifiedAt).toLocaleString('en-IN') : '',
      Notes: item.lastAudit?.notes || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Physical_Audit_Report');
    XLSX.writeFile(wb, `AssetFlow_Physical_Audit_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast.success('Audit discrepancy Excel report downloaded!');
  };

  const filteredItems = items.filter((item) => {
    const matchesStatus =
      filterStatus === 'All' ||
      (filterStatus === 'Discrepancies' && ['Location Mismatch', 'User Mismatch', 'Damaged', 'Missing'].includes(item.auditStatus)) ||
      item.auditStatus === filterStatus;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      [item.assetNo, item.sr, item.make, item.model, item.userName, item.department, item.floorCabin]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="page-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <QrCode size={22} color="var(--primary)" /> Physical QR Audit & Stock Verification
          </h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Scan QR labels or type Asset Tag / Serial to verify physical custody and export discrepancy reports.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadAudit} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={exportDiscrepancyExcel} disabled={items.length === 0}>
            <Download size={14} /> Export Audit Report (.xlsx)
          </button>
        </div>
      </div>

      {/* KPI Strip + Progress */}
      <div className="card" style={{ padding: '1rem 1.25rem', marginBottom: '1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <div><div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Total Assets</div><div style={{ fontSize: '1.25rem', fontWeight: 800 }}>{summary.total}</div></div>
          <div><div style={{ fontSize: '0.7rem', color: '#059669' }}>Verified</div><div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#059669' }}>{summary.verified}</div></div>
          <div><div style={{ fontSize: '0.7rem', color: '#d97706' }}>Mismatch</div><div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#d97706' }}>{summary.mismatch}</div></div>
          <div><div style={{ fontSize: '0.7rem', color: '#dc2626' }}>Missing / Damaged</div><div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#dc2626' }}>{summary.missing + summary.damaged}</div></div>
          <div><div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Unverified</div><div style={{ fontSize: '1.25rem', fontWeight: 800 }}>{summary.unverified}</div></div>
          <div><div style={{ fontSize: '0.7rem', color: 'var(--primary)' }}>Progress</div><div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary)' }}>{summary.completionPct}%</div></div>
        </div>
        <div style={{ height: '7px', borderRadius: '999px', backgroundColor: 'var(--border-default)', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${summary.completionPct}%`, backgroundColor: '#10b981', transition: 'width 0.3s ease' }} />
        </div>
      </div>

      {/* Scanner Panel */}
      <div className="card" style={{ padding: '1rem 1.25rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          <input
            type="text"
            className="form-control"
            style={{ flex: 2, minWidth: '200px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}
            placeholder="Scan QR / type Asset Tag or Serial Number (e.g. AST-LAP-IT-001)"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') markAsset({ status: 'Verified' });
            }}
          />
          <input
            type="text"
            className="form-control"
            style={{ flex: 1, minWidth: '140px' }}
            placeholder="Current floor/room (optional)"
            value={scannedLocation}
            onChange={(e) => setScannedLocation(e.target.value)}
          />
          <input
            type="text"
            className="form-control"
            style={{ flex: 1, minWidth: '140px' }}
            placeholder="Notes (optional)"
            value={scanNotes}
            onChange={(e) => setScanNotes(e.target.value)}
          />
          {cameraActive ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={stopCamera}>Stop Camera</button>
          ) : (
            <button type="button" className="btn btn-outline btn-sm" onClick={startCameraScan}>
              <Camera size={14} /> Camera QR
            </button>
          )}
        </div>

        {cameraActive && (
          <div style={{ marginTop: '0.75rem', borderRadius: '8px', overflow: 'hidden', maxWidth: '380px', border: '2px solid var(--primary)' }}>
            <video ref={videoRef} style={{ width: '100%', display: 'block' }} muted playsInline />
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
          <button type="button" disabled={submitting} className="btn btn-primary btn-xs" onClick={() => markAsset({ status: 'Verified' })}>
            <CheckCircle2 size={13} /> Mark Verified
          </button>
          <button type="button" disabled={submitting} className="btn btn-outline btn-xs" style={{ color: '#d97706', borderColor: '#d97706' }} onClick={() => markAsset({ status: 'Location Mismatch' })}>
            <MapPin size={13} /> Location Mismatch
          </button>
          <button type="button" disabled={submitting} className="btn btn-outline btn-xs" style={{ color: '#d97706', borderColor: '#d97706' }} onClick={() => markAsset({ status: 'User Mismatch' })}>
            <AlertTriangle size={13} /> User Mismatch
          </button>
          <button type="button" disabled={submitting} className="btn btn-outline btn-xs" style={{ color: '#dc2626', borderColor: '#dc2626' }} onClick={() => markAsset({ status: 'Damaged' })}>
            <AlertTriangle size={13} /> Damaged
          </button>
          <button type="button" disabled={submitting} className="btn btn-outline btn-xs" style={{ color: '#dc2626', borderColor: '#dc2626' }} onClick={() => markAsset({ status: 'Missing' })}>
            <XCircle size={13} /> Missing
          </button>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-default)', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ position: 'relative', minWidth: '220px', flex: 1, maxWidth: '360px' }}>
            <Search size={14} style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              className="form-control"
              style={{ paddingLeft: '2rem', fontSize: '0.8rem' }}
              placeholder="Filter assets..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select className="form-select" style={{ width: 'auto', fontSize: '0.8rem' }} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="All">All ({items.length})</option>
            <option value="Unverified">Unverified ({summary.unverified})</option>
            <option value="Verified">Verified ({summary.verified})</option>
            <option value="Discrepancies">Discrepancies ({summary.mismatch + summary.missing + summary.damaged})</option>
            <option value="Missing">Missing ({summary.missing})</option>
          </select>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-surface-raised)', borderBottom: '1px solid var(--border-default)', textAlign: 'left', color: 'var(--text-muted)', fontSize: '0.72rem' }}>
                <th style={{ padding: '0.7rem 0.9rem' }}>Asset Tag / Serial</th>
                <th style={{ padding: '0.7rem 0.9rem' }}>Device</th>
                <th style={{ padding: '0.7rem 0.9rem' }}>Custodian / Dept</th>
                <th style={{ padding: '0.7rem 0.9rem' }}>Audit Status</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Quick Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.slice(0, 100).map((item) => {
                const badge = AUDIT_BADGES[item.auditStatus] || AUDIT_BADGES.Unverified;
                return (
                  <tr key={item.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '0.6rem 0.9rem' }}>
                      <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--primary)' }}>{item.assetNo || '-'}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{item.sr}</div>
                    </td>
                    <td style={{ padding: '0.6rem 0.9rem' }}>{item.make} {item.model} <span style={{ color: 'var(--text-muted)' }}>({item.deviceType})</span></td>
                    <td style={{ padding: '0.6rem 0.9rem' }}>{item.userName} <span style={{ color: 'var(--text-muted)' }}>• {item.department}</span></td>
                    <td style={{ padding: '0.6rem 0.9rem' }}>
                      <span style={{ padding: '0.18rem 0.5rem', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 700, backgroundColor: badge.bg, color: badge.color, border: `1px solid ${badge.border}` }}>
                        {item.auditStatus}
                      </span>
                    </td>
                    <td style={{ padding: '0.6rem 0.9rem', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                        <button type="button" className="btn btn-xs btn-outline" style={{ color: '#059669' }} onClick={() => markAsset({ assetId: item.id, status: 'Verified' })}>Verify</button>
                        <button type="button" className="btn btn-xs btn-outline" style={{ color: '#dc2626' }} onClick={() => markAsset({ assetId: item.id, status: 'Missing' })}>Missing</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredItems.length === 0 && (
                <tr><td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>No assets match current filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
