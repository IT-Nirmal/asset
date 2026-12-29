import React, { useState, useEffect } from 'react';
import { Building2, ArrowRight, Wrench, ShieldAlert, Users, Laptop, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import CountUp from '../common/CountUp';

export default function PlantComparisonPanel() {
  const { isSuperAdmin, isAllPlantsView, setActivePlant } = useAuth();
  const [plants, setPlants] = useState([]);
  const [loading, setLoading] = useState(false);

  const loadComparison = async () => {
    setLoading(true);
    try {
      const res = await api.getPlantComparison();
      setPlants(res?.data || []);
    } catch {
      setPlants([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSuperAdmin && isAllPlantsView) {
      loadComparison();
    }
  }, [isSuperAdmin, isAllPlantsView]);

  if (!isSuperAdmin || !isAllPlantsView) return null;

  return (
    <div className="card" style={{ padding: '1.15rem 1.25rem', marginBottom: '1.25rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Building2 size={18} color="var(--primary)" />
          <div>
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              Live Multi-Plant Comparison
            </h3>
            <p style={{ margin: 0, fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Side-by-side health across Baisgodam & Sitapura
            </p>
          </div>
        </div>
        <button type="button" className="btn btn-outline btn-xs" onClick={loadComparison} disabled={loading}>
          <RefreshCw size={12} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
        {plants.map((p) => {
          const isSit = p.site === 'Sitapura';
          const accent = isSit ? '#7c3aed' : '#0284c7';
          return (
            <div
              key={p.site}
              style={{
                padding: '1rem',
                borderRadius: '10px',
                backgroundColor: 'var(--bg-surface-raised)',
                border: `1px solid ${isSit ? 'rgba(124,58,237,0.28)' : 'rgba(2,132,199,0.28)'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, color: accent }}>{p.label}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Utilization: <strong><CountUp value={p.utilizationPct} suffix="%" /></strong></div>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePlant(p.site)}
                  className="btn btn-xs btn-outline"
                  style={{ borderColor: accent, color: accent, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  Open <ArrowRight size={11} />
                </button>
              </div>

              <div style={{ height: '6px', borderRadius: '999px', backgroundColor: 'var(--border-default)', overflow: 'hidden' }}>
                <div style={{ width: `${p.utilizationPct}%`, height: '100%', backgroundColor: accent }} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', fontSize: '0.75rem' }}>
                <div style={{ padding: '0.45rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.67rem' }}><Laptop size={10} /> Assets</div>
                  <div style={{ fontWeight: 800, fontSize: '1rem' }}><CountUp value={p.totalAssets} /></div>
                </div>
                <div style={{ padding: '0.45rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.67rem' }}><Users size={10} /> Staff</div>
                  <div style={{ fontWeight: 800, fontSize: '1rem' }}><CountUp value={p.employees} /></div>
                </div>
                <div style={{ padding: '0.45rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.67rem' }}><CheckCircle2 size={10} /> Audited</div>
                  <div style={{ fontWeight: 800, fontSize: '1rem' }}><CountUp value={p.verifiedCount} /></div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', fontSize: '0.72rem' }}>
                <span style={{ color: '#059669', fontWeight: 600 }}>Available: {p.available}</span>
                <span style={{ color: '#d97706', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}><Wrench size={11} /> Maint: {p.maintenance}{p.overdueMaintenance > 0 ? ` (${p.overdueMaintenance} overdue)` : ''}</span>
                <span style={{ color: '#dc2626', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}><ShieldAlert size={11} /> Warranty 30d: {p.warrantyExpiring30d}</span>
              </div>

              {p.topDepartments?.length > 0 && (
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.45rem' }}>
                  Top Depts: {p.topDepartments.map((d) => `${d.name} (${d.count})`).join(' • ')}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
