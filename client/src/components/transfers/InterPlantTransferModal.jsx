import React, { useState, useMemo } from 'react';
import { ArrowLeftRight, X, Printer, CheckCircle2, Building2 } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../common/Toast';
import { launchConfettiBurst } from '../../utils/celebrate';

export function printInterPlantGatePass(result) {
  const { gatePassNo, fromSite, toSite, asset, transfer } = result;
  const win = window.open('', '_blank', 'width=860,height=680');
  if (!win) return;
  const nowStr = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  win.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Gate Pass — ${gatePassNo}</title>
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 28px; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
          .title { font-size: 20px; font-weight: 800; margin: 0; }
          .sub { font-size: 12px; color: #475569; margin-top: 3px; }
          .badge { background: #0f172a; color: #fff; padding: 6px 12px; border-radius: 6px; font-family: monospace; font-size: 13px; font-weight: 700; }
          .route { display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 18px; }
          .plant-box h4 { margin: 0; font-size: 11px; text-transform: uppercase; color: #64748b; }
          .plant-box p { margin: 3px 0 0; font-size: 16px; font-weight: 800; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px; }
          th, td { border: 1px solid #cbd5e1; padding: 9px 10px; text-align: left; }
          th { background: #f1f5f9; font-weight: 700; }
          .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 48px; }
          .sig-box { border-top: 1px solid #334155; padding-top: 6px; font-size: 12px; text-align: center; color: #334155; }
          @media print { button { display: none; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="title">VITROMED HEALTHCARE — INTER-PLANT GATE PASS</h1>
            <div class="sub">Asset Movement Challan • Generated ${nowStr} IST</div>
          </div>
          <div class="badge">${gatePassNo}</div>
        </div>
        <div class="route">
          <div class="plant-box"><h4>Source Plant</h4><p>${fromSite}</p></div>
          <div style="font-size:24px;font-weight:800;">→</div>
          <div class="plant-box"><h4>Destination Plant</h4><p>${toSite}</p></div>
        </div>
        <table>
          <tr><th>Asset Tag</th><th>Serial Number</th><th>Type</th><th>Make / Model</th><th>Condition</th></tr>
          <tr>
            <td><strong>${asset?.assetNo || '-'}</strong></td>
            <td>${asset?.sr || '-'}</td>
            <td>${asset?.deviceType || '-'}</td>
            <td>${asset?.make || ''} ${asset?.model || ''}</td>
            <td>${asset?.workingCondition || 'Good'}</td>
          </tr>
        </table>
        <table>
          <tr><th style="width:28%">Remarks / Dispatch Details</th><td>${transfer?.remarks || 'Standard Inter-Plant Stock Transfer'}</td></tr>
          <tr><th>Authorized By</th><td>${transfer?.approvedBy || 'Super Admin'}</td></tr>
        </table>
        <div class="sigs">
          <div class="sig-box">Dispatched By (${fromSite})</div>
          <div class="sig-box">Security / Carrier Signature</div>
          <div class="sig-box">Received By (${toSite} IT)</div>
        </div>
        <script>window.onload = function(){ window.print(); };</script>
      </body>
    </html>
  `);
  win.document.close();
}

export default function InterPlantTransferModal({ isOpen, onClose, assets = [], initialAsset = null, onSuccess }) {
  const { availableSites } = useAuth();
  const toast = useToast();

  const [selectedAssetId, setSelectedAssetId] = useState(initialAsset?._id || initialAsset?.id || '');
  const [destinationSite, setDestinationSite] = useState('');
  const [destinationPlantLabel, setDestinationPlantLabel] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [courierRef, setCourierRef] = useState('');
  const [handoverCondition, setHandoverCondition] = useState('Good');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState(null);

  const selectedAsset = useMemo(
    () => initialAsset || assets.find((a) => String(a._id || a.id) === String(selectedAssetId)) || null,
    [initialAsset, assets, selectedAssetId]
  );

  const currentSite = selectedAsset?.site || 'Baisgodam';
  const targetOptions = (availableSites || []).filter((s) => s.code !== currentSite);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const targetId = selectedAsset?._id || selectedAsset?.id;
    const dest = destinationSite || targetOptions[0]?.code;
    if (!targetId) return toast.error('Please select an asset');
    if (!dest) return toast.error('Please choose destination plant');

    setSubmitting(true);
    try {
      const res = await api.createInterPlantTransfer({
        assetId: targetId,
        destinationSite: dest,
        destinationPlantLabel: destinationPlantLabel || (dest === 'Sitapura' ? 'Sitapura' : 'Vitromed'),
        vehicleNo,
        courierRef,
        handoverCondition,
        remarks,
      });
      setCompletedResult(res?.data);
      launchConfettiBurst();
      toast.success(res?.message || 'Inter-plant transfer completed!');
      if (onSuccess) onSuccess();
    } catch (err) {
      toast.error(err.message || 'Transfer failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: '540px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ArrowLeftRight size={18} color="var(--primary)" />
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Inter-Plant Asset Transfer</h3>
          </div>
          <button type="button" className="btn btn-ghost btn-icon btn-xs" onClick={onClose}><X size={16} /></button>
        </div>

        {completedResult ? (
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center', textAlign: 'center', padding: '1.5rem' }}>
            <CheckCircle2 size={44} color="#10b981" />
            <div>
              <h4 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>Gate Pass Generated</h4>
              <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--primary)', fontSize: '1rem' }}>
                {completedResult.gatePassNo}
              </div>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '0.5rem 0 0' }}>
                {completedResult.asset?.assetNo || completedResult.asset?.sr} moved from <strong>{completedResult.fromSite}</strong> → <strong>{completedResult.toSite}</strong> (Available stock).
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => printInterPlantGatePass(completedResult)}>
                <Printer size={14} /> Print Gate Pass / Challan
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              {!initialAsset && (
                <div className="form-group">
                  <label className="form-label">Select Asset *</label>
                  <select
                    className="form-control"
                    required
                    value={selectedAssetId}
                    onChange={(e) => {
                      setSelectedAssetId(e.target.value);
                      setDestinationSite('');
                    }}
                  >
                    <option value="">— Choose hardware asset —</option>
                    {assets.map((a) => (
                      <option key={a._id || a.id} value={a._id || a.id}>
                        [{a.site || 'Baisgodam'}] {a.assetNo || a.sr} — {a.make} {a.model} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedAsset && (
                <div style={{ padding: '0.7rem 0.85rem', borderRadius: '8px', backgroundColor: 'var(--bg-surface-raised)', border: '1px solid var(--border-default)', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <Building2 size={16} color="var(--primary)" />
                  <div>
                    <strong>{selectedAsset.assetNo || selectedAsset.sr}</strong> • {selectedAsset.make} {selectedAsset.model}
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      Current Plant: <strong>{currentSite}</strong> • Custodian: {selectedAsset.userName || 'Unassigned'} (moved as Available stock)
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">Destination Plant *</label>
                  <select
                    className="form-control"
                    required
                    value={destinationSite || targetOptions[0]?.code || ''}
                    onChange={(e) => setDestinationSite(e.target.value)}
                  >
                    {targetOptions.map((s) => (
                      <option key={s.code} value={s.code}>{s.label || s.code}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Handover Condition</label>
                  <select className="form-control" value={handoverCondition} onChange={(e) => setHandoverCondition(e.target.value)}>
                    <option value="Good">Good</option>
                    <option value="Fair">Fair</option>
                    <option value="Needs Check">Needs Check</option>
                    <option value="Damaged">Damaged</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">Vehicle No. (optional)</label>
                  <input className="form-control" placeholder="e.g. RJ14-XX-1234" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Courier / Challan Ref</label>
                  <input className="form-control" placeholder="e.g. CH-2026-09" value={courierRef} onChange={(e) => setCourierRef(e.target.value)} />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Destination Entity Label (optional)</label>
                <input className="form-control" placeholder="Leave blank for plant default" value={destinationPlantLabel} onChange={(e) => setDestinationPlantLabel(e.target.value)} />
              </div>

              <div className="form-group">
                <label className="form-label">Remarks</label>
                <textarea className="form-control" rows={2} placeholder="Reason for inter-plant move..." value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
              <button type="submit" disabled={submitting || !selectedAsset} className="btn btn-primary btn-sm">
                {submitting ? 'Transferring...' : 'Confirm Transfer & Gate Pass'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
