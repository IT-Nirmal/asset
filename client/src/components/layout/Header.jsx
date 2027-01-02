import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  FileSpreadsheet,
  Bell,
  Plus,
  RefreshCw,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Users,
  Laptop,
  ArrowRight,
  Palette,
  Check,
  LogOut,
  ShieldAlert,
  Activity,
  Building2,
  Keyboard,
  Wrench,
  ArrowLeftRight,
  CheckCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../common/Toast';
import { countExpiringWarranties } from '../../utils/warrantyUtils';

export default function Header({
  activePage = 'dashboard',
  globalSearch = '',
  setGlobalSearch,
  onRefresh,
  onOpenAddAsset,
  onOpenBulkInward,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onDeleteNotification,
  onRefreshNotifications,
  dbConnected = false,
  sidebarOpen = true,
  onToggleSidebar,
  onToggleMobile,
  assets = [],
  employees = [],
  onSelectAsset,
  onSelectEmployee,
  onNavigate,
  onOpenShortcuts,
}) {
  const { user, logout, isSuperAdmin, isAdmin, availableSites, activePlant, setActivePlant, userSite } = useAuth();
  const toast = useToast();
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState('all'); // 'all' | 'unread' | 'maintenance' | 'transfers'
  const [notifRefreshing, setNotifRefreshing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchCategory, setSearchCategory] = useState('all'); // 'all' | 'users' | 'assets'

  // Theme Management (Defaults to White Enterprise Slate & Blue Theme)
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('it_asset_theme') || 'light';
  });
  const [liveTime, setLiveTime] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setLiveTime(new Date()), 30000);
    return () => clearInterval(t);
  }, []);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);
  const notifMenuRef = useRef(null);
  const themeMenuRef = useRef(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('it_asset_theme', theme);
  }, [theme]);

  const themeOptions = [
    {
      id: 'light',
      name: 'Enterprise Slate & Blue',
      badge: 'Default',
      desc: 'Crisp White background, Slate 900 typography & Deep Blue actions',
      colors: ['#ffffff', '#0f172a', '#1d4ed8'],
    },
    {
      id: 'bw-sky',
      name: 'Dark Slate Enterprise',
      badge: 'Dark Mode',
      desc: 'Deep slate canvas, high-contrast typography & blue highlights',
      colors: ['#090d16', '#f8fafc', '#3b82f6'],
    },
    {
      id: 'midnight',
      name: 'Midnight Navy',
      badge: 'Navy Slate',
      desc: 'Deep navy background with crisp white typography',
      colors: ['#0f172a', '#334155', '#3b82f6'],
    },
  ];

  const unreadCount = notifications.filter((n) => !n.read).length;
  const warrantyAlerts = useMemo(() => countExpiringWarranties(assets), [assets]);
  const totalAlerts = unreadCount + warrantyAlerts.criticalTotal;

  const formatNotifTime = (ts) => {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const diffMs = Date.now() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d ago`;
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
  };

  const resolveNotifTarget = (n) => {
    const isRegularUser = !isSuperAdmin && !isAdmin;
    const rawLink = String(n?.link || '').trim().replace(/^[#/]+/, '');
    const text = `${n?.type || ''} ${n?.title || ''} ${n?.message || ''}`.toLowerCase();
    const isAssignment = n?.type === 'assignment' || /issued|assigned|transfer|handover|gate pass|custody/.test(text);
    if (isRegularUser) {
      if (isAssignment || ['asset-assign', 'asset-transfer', 'inventory-all', 'assets-all'].includes(rawLink)) {
        return 'dashboard';
      }
      if (rawLink && ['dashboard', 'employee-self-service', 'audit-logs'].includes(rawLink)) return rawLink;
      return 'dashboard';
    }
    if (rawLink) return rawLink;
    if (n?.type === 'maintenance' || /maintenance|repair|issue reported|ticket/.test(text)) return 'asset-maintenance';
    if (isAssignment) return 'asset-transfer';
    if (/warranty|amc/.test(text)) return 'asset-warranty';
    if (/physical audit|qr/.test(text)) return 'physical-audit';
    return '';
  };

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (notifFilter === 'unread') return !n.read;
      if (notifFilter === 'maintenance') {
        const text = `${n.type || ''} ${n.title || ''}`.toLowerCase();
        return n.type === 'maintenance' || /maintenance|issue|repair/.test(text);
      }
      if (notifFilter === 'transfers') {
        const text = `${n.type || ''} ${n.title || ''}`.toLowerCase();
        return n.type === 'assignment' || /issued|assigned|transfer|handover|gate pass/.test(text);
      }
      return true;
    });
  }, [notifications, notifFilter]);

  const handleNotificationClick = async (n) => {
    const id = n._id || n.id;
    if (!n.read && onMarkNotificationRead && id) {
      await onMarkNotificationRead(id);
    }
    const targetPage = resolveNotifTarget(n);
    if (targetPage && onNavigate) {
      setNotifMenuOpen(false);
      onNavigate(targetPage);
    }
  };

  const handleNotifRefresh = async () => {
    if (!onRefreshNotifications) return;
    setNotifRefreshing(true);
    try {
      await onRefreshNotifications();
    } finally {
      setTimeout(() => setNotifRefreshing(false), 350);
    }
  };

  // Search results computed for global quick dropdown: Users & Assets
  const matchedEmployees = useMemo(() => {
    const q = (globalSearch || '').trim().toLowerCase();
    if (!q) return [];
    const terms = q.split(/\s+/).filter(Boolean);
    return (employees || []).filter((emp) => {
      const text = [
        emp.name,
        emp.employeeId,
        emp.department,
        emp.designation,
        emp.email,
        emp.phone,
        emp.location,
        emp.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  }, [employees, globalSearch]);

  const matchedAssets = useMemo(() => {
    const q = (globalSearch || '').trim().toLowerCase();
    if (!q) return [];
    const terms = q.split(/\s+/).filter(Boolean);
    return (assets || []).filter((item) => {
      const text = [
        item.assetNo,
        item.sr,
        item.serialNo,
        item.serialNumber,
        item.deviceType,
        item.make,
        item.model,
        item.userName,
        item.empCode,
        item.department,
        item.plant,
        item.location,
        item.floorCabin,
        item.ipAddress,
        item.hostName,
        item.status,
        item.processor,
        item.ramSize,
        item.storage,
        item.billNo,
        item.inwardNumber,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  }, [assets, globalSearch]);

  const getEmpAssetCount = (emp) => {
    if (!emp || !assets) return 0;
    const empName = (emp.name || '').trim().toLowerCase();
    const empId = (emp.employeeId || '').trim().toLowerCase();
    return assets.filter((a) => {
      const aUser = (a.userName || '').trim().toLowerCase();
      const aCode = (a.empCode || '').trim().toLowerCase();
      if (!aUser || aUser === 'unassigned') return false;
      if (empId && aCode && empId === aCode) return true;
      if (empName && aUser.includes(empName)) return true;
      return false;
    }).length;
  };


  // Close menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (notifMenuRef.current && !notifMenuRef.current.contains(e.target)) {
        setNotifMenuOpen(false);
      }
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target)) {
        setThemeMenuOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Keyboard shortcut Ctrl+K / Cmd+K to focus global search
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleRefreshClick = async () => {
    setRefreshing(true);
    try {
      if (onRefresh) await onRefresh();
      toast.info('System data refreshed');
    } catch {
      toast.error('Failed to refresh data');
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  // Dynamic breadcrumb generation
  const getBreadcrumbs = () => {
    const map = {
      dashboard: ['Overview', 'Dashboard'],
      'assets-all': ['Hardware', 'All Assets'],
      'assets-laptops': ['Hardware', 'Laptops'],
      'assets-desktops': ['Hardware', 'Desktops'],
      'assets-servers': ['Hardware', 'Servers'],
      'assets-monitors': ['Hardware', 'Monitors'],
      'assets-network': ['Hardware', 'Network Equipment'],
      'assets-printers': ['Hardware', 'Printers'],
      'assets-tablets': ['Hardware', 'Mobiles & Tablets'],
      'assets-power': ['Hardware', 'Power & Infrastructure'],
      'assets-peripherals': ['Hardware', 'Peripherals & Accessories'],
      'asset-add': ['Operations', 'Inward Asset'],
      'asset-assign': ['Operations', 'Asset Allocation'],
      'asset-transfer': ['Operations', 'Custody Transfer'],
      'asset-return': ['Operations', 'Return & Handover'],
      'asset-maintenance': ['Operations', 'Maintenance Tracker'],
      'asset-warranty': ['Operations', 'OEM Warranty Monitor'],
      'asset-retired': ['Hardware', 'Deleted & Retired Systems'],
      'org-employees': ['Organization', 'Employees'],
      'org-departments': ['Organization', 'Departments'],
      'org-locations': ['Organization', 'Facilities & Plants'],
      'org-vendors': ['Organization', 'Vendors & Suppliers'],
      'software-inventory': ['Software', 'Applications Portfolio'],
      'software-licenses': ['Software', 'SAM Licenses'],
      'network-devices': ['Infrastructure', 'Network & Racks'],
      reports: ['Auditing', 'Compliance Reports'],
      'audit-logs': ['Auditing', 'System Audit Trail'],
      'physical-audit': ['Operations', 'Physical QR Audit'],
    };
    return map[activePage] || ['System', 'Overview'];
  };

  const [section, pageTitle] = getBreadcrumbs();

  return (
    <header
      className="header-content"
      style={{
        height: '60px',
        flexShrink: 0,
        backgroundColor: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border-default)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 1rem',
        position: 'sticky',
        top: 0,
        zIndex: 30,
        gap: '0.5rem',
        minWidth: 0,
      }}
    >
      {/* Left Area: Desktop Sidebar Toggle + Mobile Hamburger + Breadcrumbs */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="btn btn-ghost btn-icon desktop-sidebar-toggle"
            title={sidebarOpen ? 'Hide Sidebar' : 'Open Sidebar'}
          >
            {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>
        )}

        {onToggleMobile && (
          <button
            type="button"
            onClick={onToggleMobile}
            className="btn btn-ghost btn-icon mobile-nav-toggle"
            id="mobile-nav-toggle"
            title="Toggle Menu"
          >
            <Menu size={20} />
          </button>
        )}

        <div className="header-breadcrumbs" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem' }}>
          <span style={{ color: 'var(--text-faint)', fontWeight: 500 }}>{section}</span>
          <span style={{ color: 'var(--border-strong)', fontSize: '0.75rem' }}>/</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{pageTitle}</span>
        </div>
      </div>

      {/* Global Search Bar with Live Quick-Search Results */}
      <div
        ref={searchContainerRef}
        className="header-search-container"
        style={{ position: 'relative', flex: '1 1 180px', minWidth: '120px', maxWidth: '300px' }}
      >
        <Search
          size={14}
          style={{
            position: 'absolute',
            left: '10px',
            top: '50%',
            transform: 'translateY(-50%)',
            color: 'var(--text-muted)',
            pointerEvents: 'none',
          }}
        />
        <input
          ref={searchInputRef}
          type="text"
          placeholder="Search staff, users, tags, serial, specs..."
          value={globalSearch}
          onFocus={() => setSearchFocused(true)}
          onChange={(e) => {
            setGlobalSearch(e.target.value);
            setSearchFocused(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (searchCategory === 'users' || (matchedEmployees.length > 0 && matchedAssets.length === 0)) {
                if (onNavigate) onNavigate('org-employees');
              } else {
                if (onNavigate) onNavigate('assets-all');
              }
              setSearchFocused(false);
            } else if (e.key === 'Escape') {
              setSearchFocused(false);
              searchInputRef.current?.blur();
            }
          }}
          className="form-control"
          style={{
            paddingLeft: '2rem',
            paddingRight: globalSearch ? '2.4rem' : '0.75rem',
            height: '34px',
            fontSize: '0.8rem',
          }}
        />
        {globalSearch && (
          <button
            type="button"
            onClick={() => {
              setGlobalSearch('');
              setSearchFocused(false);
            }}
            style={{
              position: 'absolute',
              right: '8px',
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'none',
              border: 'none',
              color: 'var(--text-faint)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={13} />
          </button>
        )}

        {/* Command Palette Quick Actions (Ctrl+K with empty query or ">" prefix) */}
        {searchFocused && (!globalSearch?.trim() || globalSearch.trim().startsWith('>')) && (() => {
          const cmdFilter = (globalSearch || '').trim().replace(/^>\s*/, '').toLowerCase();
          const quickCommands = [
            { label: 'Go to Dashboard', action: () => onNavigate && onNavigate('dashboard') },
            { label: 'Add New Asset (Inward)', action: () => onOpenAddAsset && onOpenAddAsset() },
            { label: 'Open Bulk Excel Importer', action: () => onOpenBulkInward && onOpenBulkInward() },
            { label: 'Open Physical QR Audit', action: () => onNavigate && onNavigate('physical-audit') },
            { label: 'Open Transfers & Handovers', action: () => onNavigate && onNavigate('asset-transfer') },
            { label: 'Open Repairs & Maintenance', action: () => onNavigate && onNavigate('asset-maintenance') },
            { label: 'Open OEM Warranty Monitor', action: () => onNavigate && onNavigate('asset-warranty') },
            { label: 'Open Hardware Master Fleet', action: () => onNavigate && onNavigate('assets-all') },
            ...(isSuperAdmin
              ? [
                  { label: 'Switch Plant → All Plants', action: () => setActivePlant('ALL') },
                  { label: 'Switch Plant → Baisgodam (22 Godam)', action: () => setActivePlant('Baisgodam') },
                  { label: 'Switch Plant → Sitapura', action: () => setActivePlant('Sitapura') },
                ]
              : []),
          ].filter((c) => !cmdFilter || c.label.toLowerCase().includes(cmdFilter));

          if (quickCommands.length === 0) return null;
          return (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                minWidth: '320px',
                maxWidth: '90vw',
                marginTop: '6px',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-focus)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: 'var(--shadow-xl)',
                zIndex: 100,
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '0.45rem 0.75rem', fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', backgroundColor: 'var(--bg-surface-raised)', borderBottom: '1px solid var(--border-subtle)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Quick Commands (Ctrl+K)
              </div>
              {quickCommands.map((cmd, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    cmd.action();
                    if (setGlobalSearch) setGlobalSearch('');
                    setSearchFocused(false);
                  }}
                  style={{
                    width: '100%',
                    padding: '0.52rem 0.85rem',
                    border: 'none',
                    borderBottom: '1px solid var(--border-subtle)',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <span>{cmd.label}</span>
                  <ArrowRight size={12} color="var(--text-faint)" />
                </button>
              ))}
            </div>
          );
        })()}

        {/* Live Instant Search Dropdown: Users & Assets */}
        {searchFocused && Boolean((globalSearch || '').trim()) && !globalSearch.trim().startsWith('>') && (
          <div
            style={{
              position: 'absolute',
              top: '100%',
              left: 0,
              right: 0,
              marginTop: '6px',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-focus)',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-xl)',
              zIndex: 100,
              maxHeight: '440px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Category Filter Tabs Header */}
            <div
              style={{
                padding: '0.45rem 0.65rem',
                borderBottom: '1px solid var(--border-default)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: 'var(--bg-surface-raised)',
                gap: '0.4rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <button
                  type="button"
                  onClick={() => setSearchCategory('all')}
                  style={{
                    padding: '0.2rem 0.55rem',
                    borderRadius: 'var(--radius-xs)',
                    fontSize: '0.72rem',
                    fontWeight: searchCategory === 'all' ? 700 : 500,
                    border: 'none',
                    backgroundColor: searchCategory === 'all' ? 'var(--primary-light)' : 'transparent',
                    color: searchCategory === 'all' ? 'var(--primary)' : 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  All ({matchedEmployees.length + matchedAssets.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSearchCategory('users')}
                  style={{
                    padding: '0.2rem 0.55rem',
                    borderRadius: 'var(--radius-xs)',
                    fontSize: '0.72rem',
                    fontWeight: searchCategory === 'users' ? 700 : 500,
                    border: 'none',
                    backgroundColor: searchCategory === 'users' ? 'var(--status-assigned-bg)' : 'transparent',
                    color: searchCategory === 'users' ? 'var(--status-assigned-text)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}
                >
                  <Users size={12} />
                  <span>Users ({matchedEmployees.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSearchCategory('assets')}
                  style={{
                    padding: '0.2rem 0.55rem',
                    borderRadius: 'var(--radius-xs)',
                    fontSize: '0.72rem',
                    fontWeight: searchCategory === 'assets' ? 700 : 500,
                    border: 'none',
                    backgroundColor: searchCategory === 'assets' ? 'var(--accent-teal-light)' : 'transparent',
                    color: searchCategory === 'assets' ? 'var(--accent-teal)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}
                >
                  <Laptop size={12} />
                  <span>Hardware ({matchedAssets.length})</span>
                </button>
              </div>

              <span style={{ fontSize: '0.66rem', color: 'var(--text-faint)' }}>Press ↵ Enter</span>
            </div>

            {matchedEmployees.length === 0 && matchedAssets.length === 0 ? (
              <div style={{ padding: '1.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                No users or assets matching "<strong>{globalSearch}</strong>"
              </div>
            ) : (
              <div>
                {/* 1. USERS / EMPLOYEES SECTION */}
                {(searchCategory === 'all' || searchCategory === 'users') && matchedEmployees.length > 0 && (
                  <div>
                    <div
                      style={{
                        padding: '0.4rem 0.85rem',
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        color: 'var(--primary)',
                        backgroundColor: 'var(--primary-light)',
                        borderBottom: '1px solid var(--border-subtle)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Users size={12} />
                        <span>Workforce Employees ({matchedEmployees.length})</span>
                      </div>
                      <span style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>Click to inspect user</span>
                    </div>

                    {(searchCategory === 'users' ? matchedEmployees.slice(0, 8) : matchedEmployees.slice(0, 4)).map((emp) => {
                      const empAssetCount = getEmpAssetCount(emp);
                      return (
                        <div
                          key={emp._id || emp.employeeId || emp.name}
                          onClick={() => {
                            if (onSelectEmployee) onSelectEmployee(emp);
                            setSearchFocused(false);
                          }}
                          style={{
                            padding: '0.6rem 0.85rem',
                            borderBottom: '1px solid var(--border-subtle)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.75rem',
                            transition: 'background 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                            <div
                              style={{
                                width: '30px',
                                height: '30px',
                                borderRadius: '50%',
                                backgroundColor: 'var(--primary)',
                                color: '#ffffff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 800,
                                fontSize: '0.78rem',
                                flexShrink: 0,
                              }}
                            >
                              {(emp.name || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {emp.name}
                                </span>
                                {emp.employeeId && (
                                  <span
                                    className="font-mono"
                                    style={{
                                      fontSize: '0.7rem',
                                      color: 'var(--primary)',
                                      backgroundColor: 'var(--primary-light)',
                                      padding: '0.05rem 0.35rem',
                                      borderRadius: '3px',
                                    }}
                                  >
                                    {emp.employeeId}
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', gap: '0.45rem', marginTop: '1px' }}>
                                <span>{emp.designation || 'Staff'}</span>
                                <span>•</span>
                                <span>{emp.department || 'General'}</span>
                                {emp.location && (
                                  <>
                                    <span>•</span>
                                    <span>{emp.location}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
                            <span className={`badge ${empAssetCount > 0 ? 'badge-available' : 'badge-warning'}`}>
                              {empAssetCount > 0 ? `${empAssetCount} Assets` : 'No Assets'}
                            </span>
                            <span
                              style={{
                                fontSize: '0.7rem',
                                color: 'var(--primary)',
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '2px',
                              }}
                            >
                              Inspect →
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 2. HARDWARE ASSETS SECTION */}
                {(searchCategory === 'all' || searchCategory === 'assets') && matchedAssets.length > 0 && (
                  <div>
                    <div
                      style={{
                        padding: '0.4rem 0.85rem',
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        color: 'var(--accent-teal)',
                        backgroundColor: 'var(--accent-teal-light)',
                        borderBottom: '1px solid var(--border-subtle)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Laptop size={12} />
                        <span>Hardware Assets & Machines ({matchedAssets.length})</span>
                      </div>
                      <span style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>Click to inspect asset</span>
                    </div>

                    {(searchCategory === 'assets' ? matchedAssets.slice(0, 8) : matchedAssets.slice(0, 4)).map((item) => (
                      <div
                        key={item._id}
                        onClick={() => {
                          if (onSelectAsset) onSelectAsset(item);
                          setSearchFocused(false);
                        }}
                        style={{
                          padding: '0.6rem 0.85rem',
                          borderBottom: '1px solid var(--border-subtle)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
                          <div
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: 'var(--primary-light)',
                              color: 'var(--primary)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <Laptop size={14} />
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span className="font-mono" style={{ color: 'var(--primary)' }}>{item.assetNo || item.sr}</span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item.make} {item.model}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', gap: '0.45rem' }}>
                              <span>{item.userName || 'Unassigned'}</span>
                              <span>•</span>
                              <span>{item.department || 'General'}</span>
                            </div>
                          </div>
                        </div>

                        <span className={`badge ${item.status === 'Assigned' ? 'badge-assigned' : 'badge-available'}`} style={{ flexShrink: 0 }}>
                          {item.status || 'Available'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Navigation Footer Actions */}
            <div style={{ display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--border-subtle)' }}>
              {matchedEmployees.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (onNavigate) onNavigate('org-employees');
                    setSearchFocused(false);
                  }}
                  style={{
                    padding: '0.5rem 0.85rem',
                    border: 'none',
                    background: 'var(--bg-surface-raised)',
                    color: 'var(--primary)',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    borderBottom: matchedAssets.length > 0 ? '1px solid var(--border-subtle)' : 'none',
                  }}
                >
                  <span>View all {matchedEmployees.length} matching staff in Employees Directory</span>
                  <ArrowRight size={13} />
                </button>
              )}

              {matchedAssets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (onNavigate) onNavigate('assets-all');
                    setSearchFocused(false);
                  }}
                  style={{
                    padding: '0.5rem 0.85rem',
                    border: 'none',
                    background: 'var(--bg-surface-raised)',
                    color: 'var(--accent-teal)',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                  }}
                >
                  <span>View all {matchedAssets.length} matching items in Hardware Inventory</span>
                  <ArrowRight size={13} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right Controls */}
      <div className="header-right-controls" style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', flexShrink: 0 }}>
        {/* Live IST Clock & Shortcuts Trigger */}
        <div
          className="hide-on-mobile header-clock"
          title={liveTime.toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
          style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-muted)',
            padding: '0.24rem 0.48rem',
            borderRadius: 'var(--radius-full)',
            backgroundColor: 'var(--bg-surface-raised)',
            border: '1px solid var(--border-subtle)',
            whiteSpace: 'nowrap',
          }}
        >
          {liveTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}
        </div>

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="btn btn-ghost btn-icon hide-on-mobile"
            style={{ width: '32px', height: '32px' }}
            title="Keyboard Shortcuts (?)"
            aria-label="Keyboard Shortcuts"
          >
            <Keyboard size={15} />
          </button>
        )}

        {/* Plant Scope Switcher (Super Admin) / Locked Plant Badge (Admin & User) */}
        {isSuperAdmin ? (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              height: '32px',
              padding: '0 0.55rem',
              borderRadius: 'var(--radius-full)',
              backgroundColor: activePlant === 'Sitapura' ? 'rgba(139, 92, 246, 0.12)' : activePlant === 'Baisgodam' ? 'rgba(14, 165, 233, 0.12)' : 'var(--bg-surface-raised)',
              border: `1px solid ${activePlant === 'Sitapura' ? 'rgba(139, 92, 246, 0.35)' : activePlant === 'Baisgodam' ? 'rgba(14, 165, 233, 0.35)' : 'var(--border-default)'}`,
              color: 'var(--text-primary)',
            }}
            title="Switch active plant workspace (Super Admin)"
          >
            <Building2 size={13} style={{ color: activePlant === 'Sitapura' ? '#7c3aed' : activePlant === 'Baisgodam' ? '#0284c7' : 'var(--text-muted)', flexShrink: 0 }} />
            <select
              value={activePlant}
              onChange={(e) => setActivePlant(e.target.value)}
              aria-label="Active Plant Workspace"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.73rem',
                fontWeight: 700,
                cursor: 'pointer',
                outline: 'none',
                paddingRight: '0.2rem',
              }}
            >
              <option value="ALL">All Plants</option>
              {(availableSites || []).map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label || s.code}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.72rem',
              fontWeight: 700,
              padding: '0.28rem 0.65rem',
              borderRadius: 'var(--radius-full)',
              backgroundColor: userSite === 'Sitapura' ? 'rgba(139, 92, 246, 0.12)' : 'rgba(14, 165, 233, 0.12)',
              color: userSite === 'Sitapura' ? '#7c3aed' : '#0284c7',
              border: `1px solid ${userSite === 'Sitapura' ? 'rgba(139, 92, 246, 0.3)' : 'rgba(14, 165, 233, 0.3)'}`,
            }}
            title={`Assigned Plant: ${userSite} (Isolated Workspace)`}
          >
            <Building2 size={12} />
            <span>{(availableSites || []).find((s) => s.code === userSite)?.label || userSite}</span>
          </div>
        )}

        {/* System Health Badge */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem',
            fontSize: '0.72rem',
            fontWeight: 600,
            padding: '0.28rem 0.6rem',
            borderRadius: 'var(--radius-full)',
            backgroundColor: dbConnected ? 'var(--status-available-bg)' : 'var(--status-maintenance-bg)',
            color: dbConnected ? 'var(--status-available-text)' : 'var(--status-maintenance-text)',
            border: `1px solid ${dbConnected ? 'var(--status-available-border)' : 'var(--status-maintenance-border)'}`,
          }}
          title={dbConnected ? 'PostgreSQL Connected & Ready' : 'Database Offline'}
        >
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              backgroundColor: dbConnected ? '#10b981' : '#f59e0b',
            }}
            className={dbConnected ? 'pulse-dot' : ''}
          />
          <span className="hide-on-mobile header-btn-label">{dbConnected ? 'Online' : 'Offline'}</span>
        </div>

        {/* Bulk Inward / Excel Format CTA */}
        {onOpenBulkInward && (
          <button
            type="button"
            onClick={onOpenBulkInward}
            className="btn btn-outline btn-sm hide-on-mobile header-bulk-btn"
            style={{
              height: '32px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0 0.55rem',
              borderColor: 'var(--status-assigned-border)',
              color: 'var(--primary)',
              backgroundColor: 'var(--primary-light)',
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
            title="Bulk Inward Assets via Excel / CSV"
          >
            <FileSpreadsheet size={14} />
            <span className="header-btn-label">Bulk Inward</span>
          </button>
        )}

        {/* Inward / New Asset CTA */}
        <button
          type="button"
          onClick={onOpenAddAsset}
          className="btn btn-primary btn-sm"
          style={{ height: '32px', padding: '0 0.6rem', whiteSpace: 'nowrap' }}
          title="Inward New Asset"
        >
          <Plus size={14} />
          <span className="hide-on-mobile header-btn-label">Inward Asset</span>
        </button>

        {/* Refresh Data Button */}
        <button
          type="button"
          onClick={handleRefreshClick}
          className="btn btn-outline btn-icon"
          title="Refresh Data"
          style={{ height: '32px', width: '32px', padding: 0 }}
        >
          <RefreshCw
            size={14}
            style={{
              animation: refreshing ? 'spin 0.7s linear infinite' : 'none',
            }}
          />
        </button>

        {/* Theme Switcher Popover */}
        <div style={{ position: 'relative' }} ref={themeMenuRef}>
          <button
            type="button"
            onClick={() => setThemeMenuOpen(!themeMenuOpen)}
            className="btn btn-outline"
            style={{
              height: '32px',
              padding: '0 0.65rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.76rem',
              fontWeight: 600,
              borderColor: themeMenuOpen ? 'var(--primary)' : 'var(--border-default)',
              backgroundColor: themeMenuOpen ? 'var(--bg-surface-raised)' : 'transparent',
            }}
            title="Switch UI Color Theme"
          >
            <Palette size={14} style={{ color: 'var(--primary)' }} />
            <span className="hide-on-mobile header-btn-label">Theme</span>
          </button>

          {themeMenuOpen && (
            <div
              style={{
                position: 'absolute',
                right: 0,
                top: '38px',
                width: '300px',
                backgroundColor: 'var(--bg-surface-raised)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: 'var(--shadow-xl)',
                overflow: 'hidden',
                zIndex: 70,
                animation: 'slideUp 0.15s ease-out',
              }}
            >
              <div
                style={{
                  padding: '0.75rem 0.95rem',
                  borderBottom: '1px solid var(--border-default)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Palette size={14} style={{ color: 'var(--primary)' }} />
                  <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}>Color Theme</span>
                </div>
                <span
                  style={{
                    fontSize: '0.68rem',
                    padding: '0.15rem 0.45rem',
                    borderRadius: 'var(--radius-xs)',
                    backgroundColor: 'var(--primary-light)',
                    color: 'var(--primary)',
                    fontWeight: 700,
                  }}
                >
                  {theme === 'light' || theme === 'wb-sky' ? 'White & Black' : theme === 'bw-sky' ? 'Dark Mode' : 'Midnight'}
                </span>
              </div>

              <div style={{ padding: '0.5rem' }}>
                {themeOptions.map((opt) => {
                  const isSelected = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setTheme(opt.id);
                        toast.success(`Theme switched to ${opt.name}`);
                      }}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '0.65rem 0.75rem',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: isSelected ? 'var(--primary-light)' : 'transparent',
                        border: isSelected ? '1px solid var(--border-focus)' : '1px solid transparent',
                        cursor: 'pointer',
                        marginBottom: '0.35rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                          <div
                            style={{
                              display: 'flex',
                              borderRadius: '3px',
                              overflow: 'hidden',
                              border: '1px solid rgba(128, 128, 128, 0.4)',
                            }}
                          >
                            {opt.colors.map((c, i) => (
                              <span key={i} style={{ width: '9px', height: '14px', backgroundColor: c }} />
                            ))}
                          </div>
                          <span
                            style={{
                              fontSize: '0.8rem',
                              fontWeight: isSelected ? 700 : 600,
                              color: 'var(--text-primary)',
                            }}
                          >
                            {opt.name}
                          </span>
                        </div>
                        {isSelected && <Check size={14} style={{ color: 'var(--primary)' }} />}
                      </div>
                      <p style={{ margin: 0, fontSize: '0.7rem', color: 'var(--text-muted)', paddingLeft: '2rem' }}>
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Notifications Popover */}
        <div style={{ position: 'relative' }} ref={notifMenuRef}>
          <button
            type="button"
            onClick={() => setNotifMenuOpen(!notifMenuOpen)}
            className="btn btn-outline btn-icon"
            style={{ height: '32px', width: '32px', padding: 0, position: 'relative' }}
            title="Notifications & Alerts"
          >
            <Bell size={14} />
            {totalAlerts > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: '2px',
                  right: '2px',
                  minWidth: '14px',
                  height: '14px',
                  backgroundColor: warrantyAlerts.criticalTotal > 0 ? '#ef4444' : '#38bdf8',
                  borderRadius: '9999px',
                  color: '#ffffff',
                  fontSize: '0.6rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 2px',
                }}
              >
                {totalAlerts > 9 ? '9+' : totalAlerts}
              </span>
            )}
          </button>

          {notifMenuOpen && (
            <div
              className="notif-dropdown"
              style={{
                position: 'absolute',
                right: 0,
                top: '38px',
                width: '380px',
                maxWidth: 'calc(100vw - 1.5rem)',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: 'var(--shadow-xl)',
                overflow: 'hidden',
                zIndex: 60,
                animation: 'slideUp 0.15s ease-out',
              }}
            >
              {/* Dropdown Header */}
              <div
                style={{
                  padding: '0.7rem 0.9rem',
                  borderBottom: '1px solid var(--border-default)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  backgroundColor: 'var(--bg-surface-raised)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                    Notifications
                  </span>
                  <span
                    className={totalAlerts > 0 ? 'badge badge-assigned' : 'badge badge-available'}
                    style={{ fontSize: '0.66rem' }}
                  >
                    {totalAlerts > 0 ? `${totalAlerts} New` : 'All Read'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  {unreadCount > 0 && onMarkAllNotificationsRead && (
                    <button
                      type="button"
                      onClick={onMarkAllNotificationsRead}
                      title="Mark all notifications as read"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        border: '1px solid var(--border-default)',
                        background: 'var(--bg-surface)',
                        color: 'var(--primary)',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '0.2rem 0.45rem',
                        borderRadius: 'var(--radius-xs)',
                        cursor: 'pointer',
                      }}
                    >
                      <CheckCheck size={12} />
                      <span>Mark all read</span>
                    </button>
                  )}
                  {onRefreshNotifications && (
                    <button
                      type="button"
                      onClick={handleNotifRefresh}
                      title="Refresh notifications"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '24px',
                        height: '24px',
                        border: '1px solid var(--border-default)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-muted)',
                        borderRadius: 'var(--radius-xs)',
                        cursor: 'pointer',
                      }}
                    >
                      <RefreshCw size={11} style={{ animation: notifRefreshing ? 'spin 0.7s linear infinite' : 'none' }} />
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Tabs */}
              <div
                style={{
                  display: 'flex',
                  gap: '0.25rem',
                  padding: '0.45rem 0.7rem',
                  borderBottom: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                {[
                  { id: 'all', label: `All (${notifications.length})` },
                  { id: 'unread', label: `Unread (${unreadCount})` },
                  { id: 'maintenance', label: 'Maint' },
                  { id: 'transfers', label: 'Transfers' },
                ].map((tab) => {
                  const active = notifFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setNotifFilter(tab.id)}
                      style={{
                        padding: '0.22rem 0.5rem',
                        fontSize: '0.69rem',
                        fontWeight: active ? 700 : 600,
                        borderRadius: 'var(--radius-xs)',
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: active ? 'var(--primary-light)' : 'transparent',
                        color: active ? 'var(--primary)' : 'var(--text-muted)',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Warranty & AMC Expiry Quick Alerts */}
              {warrantyAlerts.criticalTotal > 0 && (
                <div
                  style={{
                    padding: '0.65rem 0.9rem',
                    backgroundColor: 'rgba(239, 68, 68, 0.06)',
                    borderBottom: '1px solid rgba(239, 68, 68, 0.15)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#ef4444', fontWeight: 700, fontSize: '0.75rem' }}>
                    <ShieldAlert size={14} />
                    <span>Warranty & AMC Expiration Alert</span>
                  </div>
                  <div style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', marginTop: '0.2rem', lineHeight: 1.4 }}>
                    {warrantyAlerts.expired > 0 && <div>• <strong>{warrantyAlerts.expired}</strong> asset(s) with expired warranty/AMC</div>}
                    {warrantyAlerts.urgent > 0 && <div>• <strong>{warrantyAlerts.urgent}</strong> asset(s) expiring within 30 days</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifMenuOpen(false);
                      if (onNavigate) onNavigate('asset-warranty');
                    }}
                    style={{
                      marginTop: '0.35rem',
                      background: 'none',
                      border: 'none',
                      color: 'var(--primary)',
                      fontSize: '0.71rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: 0,
                      textDecoration: 'underline',
                    }}
                  >
                    Open Warranty Register →
                  </button>
                </div>
              )}

              {/* Notification List */}
              <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                {filteredNotifications.length === 0 ? (
                  <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                    {notifications.length === 0 && warrantyAlerts.criticalTotal === 0
                      ? 'No unread notifications or alerts'
                      : `No notifications in "${notifFilter}" view`}
                  </div>
                ) : (
                  filteredNotifications.map((n, i) => {
                    const id = n._id || n.id || i;
                    const isUnread = !n.read;
                    const rawText = `${n.type || ''} ${n.title || ''}`.toLowerCase();
                    const isMaint = n.type === 'maintenance' || /maintenance|issue|repair/.test(rawText);
                    const isTransfer = n.type === 'assignment' || /issued|assigned|transfer|handover|gate pass/.test(rawText);
                    const IconComp = isMaint ? Wrench : isTransfer ? ArrowLeftRight : ShieldAlert;
                    const iconColor = isMaint ? '#d97706' : isTransfer ? '#2563eb' : '#64748b';
                    const iconBg = isMaint ? 'rgba(245, 158, 11, 0.12)' : isTransfer ? 'rgba(37, 99, 235, 0.1)' : 'var(--bg-surface-raised)';
                    const targetPage = resolveNotifTarget(n);

                    return (
                      <div
                        key={id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleNotificationClick(n)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleNotificationClick(n);
                          }
                        }}
                        style={{
                          padding: '0.7rem 0.85rem',
                          borderBottom: '1px solid var(--border-subtle)',
                          borderLeft: isUnread ? '3px solid var(--primary)' : '3px solid transparent',
                          backgroundColor: isUnread ? 'rgba(59, 130, 246, 0.05)' : 'transparent',
                          cursor: targetPage || isUnread ? 'pointer' : 'default',
                          display: 'flex',
                          gap: '0.6rem',
                          alignItems: 'flex-start',
                          transition: 'background-color 0.12s ease',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)')}
                        onMouseLeave={(e) =>
                          (e.currentTarget.style.backgroundColor = isUnread ? 'rgba(59, 130, 246, 0.05)' : 'transparent')
                        }
                      >
                        <div
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: iconBg,
                            color: iconColor,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            marginTop: '1px',
                          }}
                        >
                          <IconComp size={13} />
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem' }}>
                            <span
                              style={{
                                fontSize: '0.76rem',
                                fontWeight: isUnread ? 700 : 500,
                                color: isUnread ? 'var(--text-primary)' : 'var(--text-secondary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {n.title || n.subject || 'Notification'}
                            </span>
                            {isUnread && (
                              <span
                                style={{
                                  width: '7px',
                                  height: '7px',
                                  borderRadius: '50%',
                                  backgroundColor: 'var(--primary)',
                                  flexShrink: 0,
                                }}
                                title="Unread"
                              />
                            )}
                          </div>

                          <div
                            style={{
                              color: 'var(--text-muted)',
                              marginTop: '2px',
                              fontSize: '0.71rem',
                              lineHeight: 1.38,
                              wordBreak: 'break-word',
                            }}
                          >
                            {n.message}
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginTop: '0.35rem',
                              gap: '0.4rem',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.65rem', color: 'var(--text-faint)' }}>
                              {n.createdAt && <span>{formatNotifTime(n.createdAt)}</span>}
                              {isSuperAdmin && activePlant === 'ALL' && n.site && (
                                <span
                                  style={{
                                    padding: '0.05rem 0.3rem',
                                    borderRadius: '3px',
                                    backgroundColor: n.site === 'Sitapura' ? 'rgba(139, 92, 246, 0.12)' : 'rgba(14, 165, 233, 0.12)',
                                    color: n.site === 'Sitapura' ? '#7c3aed' : '#0284c7',
                                    fontWeight: 700,
                                  }}
                                >
                                  {n.site}
                                </span>
                              )}
                              {targetPage && (
                                <span style={{ color: 'var(--primary)', fontWeight: 600 }}>Open →</span>
                              )}
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                              {isUnread && onMarkNotificationRead && (n._id || n.id) && (
                                <button
                                  type="button"
                                  title="Mark as read"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMarkNotificationRead(n._id || n.id);
                                  }}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--primary)',
                                    cursor: 'pointer',
                                    padding: '2px 4px',
                                    borderRadius: '3px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Check size={12} />
                                </button>
                              )}
                              {(isSuperAdmin || isAdmin) && onDeleteNotification && (n._id || n.id) && (
                                <button
                                  type="button"
                                  title="Delete notification"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteNotification(n._id || n.id);
                                  }}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    color: 'var(--text-faint)',
                                    cursor: 'pointer',
                                    padding: '2px 4px',
                                    borderRadius: '3px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Clean Admin Profile Badge */}
        <div
          className="header-profile-badge"
          title={`${user?.name || 'IT Administrator'} (${user?.role || 'IT Admin'})`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.24rem 0.5rem',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-surface-raised)',
            border: '1px solid var(--border-default)',
          }}
        >
          <div
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '50%',
              backgroundColor: 'var(--primary)',
              color: '#ffffff',
              fontSize: '0.68rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {(user?.name || 'A').charAt(0)}
          </div>
          <span className="header-user-name" style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
            {user?.name || 'IT Administrator'}
          </span>
          <span
            className="header-user-role"
            style={{
              fontSize: '0.64rem',
              padding: '0.08rem 0.32rem',
              borderRadius: 'var(--radius-xs)',
              backgroundColor: 'var(--primary-light)',
              color: 'var(--primary)',
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            {user?.role || 'IT Admin'}
          </span>
        </div>

        {/* Activity & Audit Trail Quick Shortcut */}
        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate('audit-logs');
          }}
          className="btn btn-outline btn-icon"
          title="View Activity & Audit Trail"
          style={{ height: '32px', width: '32px', padding: 0 }}
        >
          <Activity size={14} style={{ color: 'var(--primary)' }} />
        </button>

        {/* Sign Out Action Button */}
        <button
          type="button"
          onClick={() => {
            logout();
            toast.info('You have been signed out', 'Session Ended');
          }}
          className="btn btn-outline btn-xs"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            color: '#ef4444',
            borderColor: 'rgba(239, 68, 68, 0.25)',
            backgroundColor: 'rgba(239, 68, 68, 0.04)',
            padding: '0.3rem 0.6rem',
            fontSize: '0.72rem',
            fontWeight: 600,
            borderRadius: 'var(--radius-sm)',
            cursor: 'pointer',
          }}
          title="Sign Out of Session"
        >
          <LogOut size={13} />
          <span className="header-signout-label">Sign Out</span>
        </button>
      </div>
    </header>
  );
}