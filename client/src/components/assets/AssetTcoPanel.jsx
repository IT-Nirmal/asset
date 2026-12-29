import React, { useState, useEffect } from 'react';
import { TrendingUp, AlertTriangle, CheckCircle2, Wrench } from 'lucide-react';
import { api } from '../../services/api';

const fmtINR = (val) =>
  `₹${(Number(val) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function AssetTcoPanel({ assetId }) {
  const [tco, setTco] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!assetId) return;
    let active = true;
    setLoading(true);
    api
      .getAssetTco(assetId)
      .then((res) => {
        if (active) setTco(res?.data || null);
      })
      .catch(() => {
        if (active) setTco(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [assetId]);

  if (loading || !tco) return null;

  const barPct = Math.min(100, tco.repairRatioPercent || 0);
  const isAlert = Boolean(tco.replaceRecommended);

  return (
    <div
      style={{
        padding: '0.85rem 1rem',
        borderRadius: '10px',
        backgroundColor: isAlert ? 'rgba(245, 158, 11, 0.08)' : 'var(--bg-surface-raised)',
        border: `1px solid ${isAlert ? 'rgba(245, 158, 11, 0.35)' : 'var(--border-default)'}`,
        display: 'flex',
        flexDirection: 'column',
        gap: '0.6rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
          <TrendingUp size={15} color={isAlert ? '#d97706' : 'var(--primary)'} />
          <span>Lifecycle & Total Cost of Ownership (TCO)</span>
        </div>
        {isAlert ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.18rem 0.55rem',
              borderRadius: '999px',
              fontSize: '0.7rem',
              fontWeight: 700,
              backgroundColor: 'rgba(245, 158, 11, 0.18)',
              color: '#b45309',
              border: '1px solid rgba(245, 158, 11, 0.4)',
            }}
          >
            <AlertTriangle size={12} /> Consider Replacement
          </span>
        ) : (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.18rem 0.55rem',
              borderRadius: '999px',
              fontSize: '0.7rem',
              fontWeight: 600,
              backgroundColor: 'var(--status-available-bg)',
              color: 'var(--status-available-text)',
            }}
          >
            <CheckCircle2 size={12} /> Healthy Lifecycle
          </span>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.6rem' }}>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Purchase Value</div>
          <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>{fmtINR(tco.purchasePrice)}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
            <Wrench size={10} /> Repair Spend ({tco.maintenanceCount})
          </div>
          <div style={{ fontSize: '0.92rem', fontWeight: 700, color: isAlert ? '#d97706' : 'var(--text-primary)' }}>{fmtINR(tco.maintenanceCost)}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Total TCO</div>
          <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--primary)' }}>{fmtINR(tco.totalCostOfOwnership)}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Asset Age</div>
          <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>{tco.ageYears ? `${tco.ageYears} yrs` : 'N/A'}</div>
        </div>
      </div>

      {tco.purchasePrice > 0 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>
            <span>Repair-to-Value Ratio</span>
            <span style={{ fontWeight: 700, color: isAlert ? '#d97706' : 'var(--text-secondary)' }}>{tco.repairRatioPercent}% (alert at 40%)</span>
          </div>
          <div style={{ height: '6px', borderRadius: '999px', backgroundColor: 'var(--border-default)', overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${barPct}%`,
                backgroundColor: barPct >= 40 ? '#d97706' : barPct >= 25 ? '#eab308' : '#10b981',
                transition: 'width 0.3s ease',
              }}
            />
          </div>
        </div>
      )}

      {tco.recommendationReason && (
        <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 500 }}>
          {tco.recommendationReason}
        </div>
      )}
    </div>
  );
}
