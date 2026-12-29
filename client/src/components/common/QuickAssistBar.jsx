import React, { useEffect, useState, useRef } from 'react';
import { Keyboard, X, ArrowUp, Command } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from './Toast';

const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], label: 'Command Palette & Global Search' },
  { keys: ['?'], label: 'Show / Hide Keyboard Shortcuts' },
  { keys: ['Esc'], label: 'Close Shortcuts / Modal' },
  { keys: ['G', 'D'], label: 'Go to Dashboard' },
  { keys: ['G', 'A'], label: 'Go to All Hardware Assets' },
  { keys: ['G', 'P'], label: 'Go to Physical QR Audit' },
  { keys: ['G', 'T'], label: 'Go to Transfers Register' },
  { keys: ['G', 'M'], label: 'Go to Repairs & Maintenance' },
  { keys: ['G', 'E'], label: 'Go to Employees Directory' },
];

export default function QuickAssistBar({ onNavigate, onToggleExternal, externalOpen, setExternalOpen }) {
  const { isUserOnly } = useAuth();
  const toast = useToast();
  const [internalOpen, setInternalOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const chordRef = useRef({ key: null, ts: 0 });

  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = setExternalOpen || setInternalOpen;

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      setShowScrollTop(y > 320);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

      if (e.key === 'Escape' && open) {
        setOpen(false);
        return;
      }
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setOpen((prev) => !prev);
        return;
      }

      if (isUserOnly || !onNavigate) return;

      const lower = e.key.toLowerCase();
      const now = Date.now();
      if (lower === 'g') {
        chordRef.current = { key: 'g', ts: now };
        return;
      }
      if (chordRef.current.key === 'g' && now - chordRef.current.ts < 900) {
        chordRef.current = { key: null, ts: 0 };
        const routes = {
          d: ['dashboard', 'Dashboard'],
          a: ['assets-all', 'Hardware Assets'],
          p: ['physical-audit', 'Physical QR Audit'],
          t: ['asset-transfer', 'Transfers'],
          m: ['asset-maintenance', 'Maintenance'],
          e: ['org-employees', 'Employees'],
        };
        if (routes[lower]) {
          e.preventDefault();
          onNavigate(routes[lower][0]);
          toast.info(`Jumped to ${routes[lower][1]}`, 'Shortcut');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen, onNavigate, isUserOnly, toast]);

  return (
    <>
      {showScrollTop && (
        <button
          type="button"
          className="af-scroll-top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          title="Back to top"
          aria-label="Back to top"
        >
          <ArrowUp size={18} />
        </button>
      )}

      {open && (
        <div className="modal-overlay" style={{ zIndex: 9990 }} onClick={() => setOpen(false)}>
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '460px', width: '92vw' }}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Keyboard size={18} color="var(--primary)" />
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Keyboard Shortcuts</h3>
              </div>
              <button type="button" className="btn btn-ghost btn-icon btn-xs" onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {SHORTCUTS.map((s, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.5rem 0.65rem',
                    borderRadius: '7px',
                    backgroundColor: 'var(--bg-surface-raised)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.8rem',
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{s.label}</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    {s.keys.map((k, i) => (
                      <React.Fragment key={i}>
                        <kbd
                          style={{
                            padding: '0.15rem 0.42rem',
                            borderRadius: '5px',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            backgroundColor: 'var(--bg-surface)',
                            border: '1px solid var(--border-strong)',
                            boxShadow: '0 1px 0 var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {k === 'Ctrl' ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}><Command size={10} />Ctrl</span> : k}
                        </kbd>
                        {i < s.keys.length - 1 && <span style={{ fontSize: '0.68rem', color: 'var(--text-faint)' }}>+</span>}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.4rem', textAlign: 'center' }}>
                Tip: Type <strong>&gt;</strong> inside the search bar to run Quick Commands!
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
