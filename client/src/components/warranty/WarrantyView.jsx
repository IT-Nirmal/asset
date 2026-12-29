import React, { useState, useMemo } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Clock,
  Calendar,
  Download,
  Search,
  Eye,
  Edit,
  CheckCircle2,
  XCircle,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  LayoutGrid,
  List,
  Building2,
  Printer,
  Copy,
  Check,
  AlertTriangle,
  Sparkles,
  BarChart3,
  TrendingUp,
  CalendarRange,
} from 'lucide-react';
import { useToast } from '../common/Toast';
import CountUp from '../common/CountUp';
import { compareSortValues, getMakeModelLabel } from '../../utils/tableSort';

const BUCKET_META = {
  all: { label: 'All Tracked', color: 'var(--primary)', hex: '#2563eb' },
  due90: { label: 'Renewals Due (≤ 90d)', color: '#f97316', hex: '#f97316' },
  '30d': { label: 'Critical (≤ 30d)', color: '#ef4444', hex: '#ef4444' },
  '60d': { label: '31–60 Days', color: '#f59e0b', hex: '#f59e0b' },
  '90d': { label: '61–90 Days', color: '#3b82f6', hex: '#3b82f6' },
  active: { label: 'Active (> 90d)', color: '#10b981', hex: '#10b981' },
  expired: { label: 'Expired', color: '#e11d48', hex: '#e11d48' },
  none: { label: 'No Warranty Date', color: '#64748b', hex: '#64748b' },
};

const formatDateShort = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const getMonthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export default function WarrantyView({
  assets = [],
  onViewDetails,
  onEditAsset,
}) {
  const toast = useToast();
  const [selectedBucket, setSelectedBucket] = useState('all'); // 'all' | 'due90' | '30d' | '60d' | '90d' | 'expired' | 'active' | 'none'
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedDeviceType, setSelectedDeviceType] = useState('All');
  const [selectedPlant, setSelectedPlant] = useState('All');
  const [selectedVendor, setSelectedVendor] = useState('All');
  const [selectedMonth, setSelectedMonth] = useState(null); // 'YYYY-MM'
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('warrantyEndDate');
  const [sortOrder, setSortOrder] = useState('asc');
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'cards' | 'timeline'
  const [showInsights, setShowInsights] = useState(true);
  const [copiedSerial, setCopiedSerial] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = viewMode === 'cards' ? 12 : viewMode === 'timeline' ? 20 : 15;

  const now = useMemo(() => new Date(), []);

  // Calculate detailed warranty info + elapsed progress percentage
  const getWarrantyInfo = (asset) => {
    if (!asset.warrantyEndDate) {
      return { status: 'none', days: null, label: 'No Record', progress: 0, monthKey: null, endDate: null };
    }
    const end = new Date(asset.warrantyEndDate);
    if (Number.isNaN(end.getTime())) {
      return { status: 'none', days: null, label: 'Invalid Date', progress: 0, monthKey: null, endDate: null };
    }

    const diffTime = end.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    // Calculate lifecycle elapsed % between start (or purchaseDate or end-365d) and end
    let startMs = asset.warrantyStartDate
      ? new Date(asset.warrantyStartDate).getTime()
      : asset.purchaseDate
        ? new Date(asset.purchaseDate).getTime()
        : end.getTime() - 365 * 86400000;
    if (Number.isNaN(startMs) || startMs >= end.getTime()) {
      startMs = end.getTime() - 365 * 86400000;
    }
    const totalSpan = Math.max(1, end.getTime() - startMs);
    const remainingPct = Math.max(0, Math.min(100, Math.round(((end.getTime() - now.getTime()) / totalSpan) * 100)));

    let status = 'active';
    let label = `${diffDays}d left`;
    if (diffDays < 0) {
      status = 'expired';
      label = `Expired ${Math.abs(diffDays)}d ago`;
    } else if (diffDays <= 30) {
      status = '30d';
      label = `${diffDays}d left • Critical`;
    } else if (diffDays <= 60) {
      status = '60d';
      label = `${diffDays}d left`;
    } else if (diffDays <= 90) {
      status = '90d';
      label = `${diffDays}d left`;
    }

    return {
      status,
      days: diffDays,
      label,
      progress: diffDays < 0 ? 0 : remainingPct,
      monthKey: getMonthKey(end),
      endDate: end,
    };
  };

  // Precompute metrics, 12-month forecast, and OEM breakdown
  const analytics = useMemo(() => {
    let expired = 0;
    let in30 = 0;
    let in60 = 0;
    let in90 = 0;
    let active = 0;
    let missing = 0;
    let totalRecorded = 0;
    let coveredValue = 0;
    let atRiskValue = 0;

    // Build next 12 months buckets
    const monthSlots = [];
    const monthMap = new Map();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const key = getMonthKey(d);
      const slot = {
        key,
        label: d.toLocaleDateString('en-IN', { month: 'short' }),
        fullLabel: d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
        count: 0,
        critical: i === 0,
      };
      monthSlots.push(slot);
      monthMap.set(key, slot);
    }

    const vendorMap = new Map();

    assets.forEach((a) => {
      const info = getWarrantyInfo(a);
      const price = Number(a.purchasePrice) || 0;
      const vendorKey = (a.vendor || a.vendorName || a.make || 'OEM Direct').trim() || 'OEM Direct';

      if (info.status === 'none') {
        missing++;
        return;
      }

      totalRecorded++;
      if (info.status === 'expired') {
        expired++;
        atRiskValue += price;
      } else {
        coveredValue += price;
        if (info.status === '30d') {
          in30++;
          atRiskValue += price;
        } else if (info.status === '60d') in60++;
        else if (info.status === '90d') in90++;
        else if (info.status === 'active') active++;
      }

      if (info.monthKey && monthMap.has(info.monthKey)) {
        monthMap.get(info.monthKey).count++;
      }

      const prevV = vendorMap.get(vendorKey) || { name: vendorKey, total: 0, expiring: 0, expired: 0 };
      prevV.total++;
      if (info.status === 'expired') prevV.expired++;
      else if (info.status === '30d' || info.status === '60d' || info.status === '90d') prevV.expiring++;
      vendorMap.set(vendorKey, prevV);
    });

    const totalAssets = assets.length;
    const validActive = totalRecorded - expired;
    const coveragePct = totalAssets > 0 ? Math.round((validActive / totalAssets) * 100) : 0;
    const trackedPct = totalAssets > 0 ? Math.round((totalRecorded / totalAssets) * 100) : 0;
    const maxMonthCount = Math.max(1, ...monthSlots.map((m) => m.count));

    const topVendors = Array.from(vendorMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
    const maxVendorTotal = Math.max(1, ...topVendors.map((v) => v.total));

    return {
      totalAssets,
      totalRecorded,
      validActive,
      due90: in30 + in60 + in90,
      expired,
      in30,
      in60,
      in90,
      active,
      missing,
      coveragePct,
      trackedPct,
      coveredValue: Math.round(coveredValue),
      atRiskValue: Math.round(atRiskValue),
      monthSlots,
      maxMonthCount,
      topVendors,
      maxVendorTotal,
    };
  }, [assets, now]);

  // Filter options
  const plantOptions = useMemo(() => {
    const set = new Set();
    assets.forEach((a) => a.plant && set.add(a.plant));
    return Array.from(set).sort();
  }, [assets]);

  const categoryOptions = useMemo(() => {
    const set = new Set();
    assets.forEach((a) => {
      const c = a.category || a.deviceType;
      if (c) set.add(c);
    });
    return Array.from(set).sort();
  }, [assets]);

  const deviceTypeOptions = useMemo(() => {
    const set = new Set();
    assets.forEach((a) => {
      const dt = (a.deviceType || '').trim();
      if (dt) set.add(dt);
    });
    return Array.from(set).sort();
  }, [assets]);

  // Filtered assets
  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      const info = getWarrantyInfo(asset);

      // Bucket filter
      if (selectedBucket === '30d' && info.status !== '30d') return false;
      if (selectedBucket === '60d' && info.status !== '60d') return false;
      if (selectedBucket === '90d' && info.status !== '90d') return false;
      if (selectedBucket === 'due90' && !['30d', '60d', '90d'].includes(info.status)) return false;
      if (selectedBucket === 'expired' && info.status !== 'expired') return false;
      if (selectedBucket === 'active' && info.status !== 'active') return false;
      if (selectedBucket === 'none' && info.status !== 'none') return false;
      if (selectedBucket === 'all' && info.status === 'none') return false;

      // Month filter
      if (selectedMonth && info.monthKey !== selectedMonth) return false;

      // Vendor filter
      if (selectedVendor !== 'All') {
        const vName = (asset.vendor || asset.vendorName || asset.make || 'OEM Direct').trim() || 'OEM Direct';
        if (vName !== selectedVendor) return false;
      }

      // Category filter
      if (selectedCategory !== 'All') {
        const cat = asset.category || asset.deviceType || '';
        if (cat !== selectedCategory) return false;
      }

      // Device Type filter
      if (selectedDeviceType !== 'All' && (asset.deviceType || '').trim() !== selectedDeviceType) {
        return false;
      }

      // Plant filter
      if (selectedPlant !== 'All' && asset.plant !== selectedPlant) {
        return false;
      }

      // Search filter
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const hay = [
          asset.assetNo,
          asset.sr,
          asset.make,
          asset.model,
          asset.vendor,
          asset.vendorName,
          asset.userName,
          asset.department,
          asset.warrantyDetails,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [assets, selectedBucket, selectedMonth, selectedVendor, selectedCategory, selectedDeviceType, selectedPlant, searchTerm, now]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
    setCurrentPage(1);
  };

  const getSortIcon = (field) => {
    if (sortBy !== field) return <ArrowUpDown size={12} color="var(--text-faint)" />;
    return sortOrder === 'asc' ? <ArrowUp size={12} color="var(--primary)" /> : <ArrowDown size={12} color="var(--primary)" />;
  };

  // Sorted assets
  const sortedAssets = useMemo(() => {
    const getSortValue = (a) => {
      if (sortBy === 'model') return getMakeModelLabel(a);
      if (sortBy === 'category') return a.category || a.deviceType || '';
      if (sortBy === 'vendor') return a.vendor || a.vendorName || a.make || '';
      if (sortBy === 'warrantyEndDate') {
        const t = a.warrantyEndDate ? new Date(a.warrantyEndDate).getTime() : NaN;
        return Number.isNaN(t) ? '' : t;
      }
      if (sortBy === 'daysRemaining') {
        const info = getWarrantyInfo(a);
        return info.days === null ? '' : info.days;
      }
      return a[sortBy] ?? '';
    };
    return [...filteredAssets].sort((a, b) => compareSortValues(getSortValue(a), getSortValue(b), sortOrder));
  }, [filteredAssets, sortBy, sortOrder]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(sortedAssets.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedAssets = useMemo(() => {
    const start = (safePage - 1) * itemsPerPage;
    return sortedAssets.slice(start, start + itemsPerPage);
  }, [sortedAssets, safePage, itemsPerPage]);

  // Chronological timeline groups (always ordered earliest -> latest expiry for timeline storytelling)
  const timelineGroups = useMemo(() => {
    if (viewMode !== 'timeline') return [];
    const chronological = [...paginatedAssets].sort((a, b) => {
      const ta = a.warrantyEndDate ? new Date(a.warrantyEndDate).getTime() : Infinity;
      const tb = b.warrantyEndDate ? new Date(b.warrantyEndDate).getTime() : Infinity;
      if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
      if (Number.isNaN(ta)) return 1;
      if (Number.isNaN(tb)) return -1;
      return ta - tb;
    });

    const groups = [];
    const map = new Map();
    for (const asset of chronological) {
      const info = getWarrantyInfo(asset);
      let groupKey = 'unrecorded';
      let label = 'No Warranty Date Recorded';
      let tone = '#64748b';
      let sortOrder = 999999;

      if (info.endDate) {
        const y = info.endDate.getFullYear();
        const m = info.endDate.getMonth();
        if (info.status === 'expired') {
          groupKey = 'expired-' + getMonthKey(info.endDate);
          label = `Expired • ${info.endDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}`;
          tone = '#e11d48';
          sortOrder = y * 100 + m;
        } else {
          groupKey = getMonthKey(info.endDate);
          label = info.endDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
          tone = info.status === '30d' ? '#ef4444' : info.status === '60d' ? '#f59e0b' : info.status === '90d' ? '#3b82f6' : '#10b981';
          sortOrder = y * 100 + m;
        }
      }

      if (!map.has(groupKey)) {
        const g = { key: groupKey, label, tone, sortOrder, isPast: info.status === 'expired', items: [] };
        map.set(groupKey, g);
        groups.push(g);
      }
      map.get(groupKey).items.push({ asset, info });
    }
    return groups.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [paginatedAssets, viewMode, now]);

  const handleCopySerial = (sr) => {
    if (!sr || sr === 'N/A') return;
    navigator.clipboard?.writeText(sr).then(() => {
      setCopiedSerial(sr);
      toast.info(`Serial ${sr} copied`);
      setTimeout(() => setCopiedSerial(null), 1500);
    });
  };

  const resetAllFilters = () => {
    setSearchTerm('');
    setSelectedCategory('All');
    setSelectedDeviceType('All');
    setSelectedPlant('All');
    setSelectedVendor('All');
    setSelectedMonth(null);
    setSelectedBucket('all');
    setCurrentPage(1);
  };

  const hasActiveFilters = Boolean(
    searchTerm ||
      selectedCategory !== 'All' ||
      selectedDeviceType !== 'All' ||
      selectedPlant !== 'All' ||
      selectedVendor !== 'All' ||
      selectedMonth ||
      selectedBucket !== 'all'
  );

  const handleExportCSV = () => {
    if (filteredAssets.length === 0) {
      return toast.warning('No warranty records match current filters');
    }
    const headers = [
      'Asset Tag',
      'Serial Number',
      'Category',
      'Make',
      'Model',
      'Plant',
      'Custodian',
      'Vendor / OEM',
      'Warranty Start Date',
      'Warranty End Date',
      'Days Remaining',
      'Warranty Status',
      'Warranty Details',
    ];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredAssets.map((a) => {
      const info = getWarrantyInfo(a);
      return [
        a.assetNo || '',
        a.sr || '',
        a.category || a.deviceType || '',
        a.make || '',
        a.model || '',
        a.plant || '',
        a.userName || 'Unassigned',
        a.vendor || a.vendorName || '',
        a.warrantyStartDate ? new Date(a.warrantyStartDate).toLocaleDateString('en-IN') : '',
        a.warrantyEndDate ? new Date(a.warrantyEndDate).toLocaleDateString('en-IN') : '',
        info.days !== null ? info.days : 'N/A',
        info.status,
        a.warrantyDetails || '',
      ]
        .map(esc)
        .join(',');
    });

    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Warranty_Schedule_${selectedBucket}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredAssets.length} warranty records to CSV`);
  };

  const getBadgeForStatus = (info) => {
    if (info.status === 'expired') {
      return { bg: 'rgba(225, 29, 72, 0.12)', color: '#e11d48', bar: '#e11d48' };
    }
    if (info.status === '30d') {
      return { bg: 'rgba(239, 68, 68, 0.12)', color: '#dc2626', bar: '#ef4444' };
    }
    if (info.status === '60d') {
      return { bg: 'rgba(245, 158, 11, 0.14)', color: '#d97706', bar: '#f59e0b' };
    }
    if (info.status === '90d') {
      return { bg: 'rgba(59, 130, 246, 0.12)', color: '#2563eb', bar: '#3b82f6' };
    }
    if (info.status === 'active') {
      return { bg: 'rgba(16, 185, 129, 0.12)', color: '#059669', bar: '#10b981' };
    }
    return { bg: 'rgba(100, 116, 139, 0.12)', color: '#64748b', bar: '#94a3b8' };
  };

  // SVG Donut Gauge math
  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference - (analytics.coveragePct / 100) * ringCircumference;
  const ringColor =
    analytics.coveragePct >= 75 ? '#10b981' : analytics.coveragePct >= 40 ? '#f59e0b' : '#ef4444';

  const stackedSegments = [
    { id: 'active', label: 'Active (>90d)', count: analytics.active, color: '#10b981' },
    { id: '90d', label: '61–90d', count: analytics.in90, color: '#3b82f6' },
    { id: '60d', label: '31–60d', count: analytics.in60, color: '#f59e0b' },
    { id: '30d', label: '≤30d Critical', count: analytics.in30, color: '#ef4444' },
    { id: 'expired', label: 'Expired', count: analytics.expired, color: '#e11d48' },
    { id: 'none', label: 'No Record', count: analytics.missing, color: '#94a3b8' },
  ].filter((s) => s.count > 0);

  return (
    <div className="page-container wm-page" style={{ maxWidth: '1600px', margin: '0 auto', padding: '1.25rem 1.75rem 4rem' }}>
      {/* Hero Banner with Coverage Health Ring */}
      <div className="wm-hero">
        <div className="wm-hero-left">
          <div className="wm-hero-icon">
            <ShieldCheck size={24} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h1 className="wm-hero-title">OEM Warranty &amp; AMC Monitor</h1>
              <span className="wm-live-pill">
                <Sparkles size={11} />
                <span>Live Coverage</span>
              </span>
            </div>
            <p className="wm-hero-sub">
              Track OEM protection, 30/60/90-day renewal waves, 12-month expiration forecasts, and Annual Maintenance Contracts.
            </p>
            <div className="wm-hero-stats-inline">
              <span>
                <strong>{analytics.totalAssets}</strong> total assets
              </span>
              <span className="wm-dot">•</span>
              <span>
                <strong>{analytics.totalRecorded}</strong> tracked warranties ({analytics.trackedPct}%)
              </span>
              {analytics.due90 > 0 && (
                <>
                  <span className="wm-dot">•</span>
                  <span style={{ color: '#fdba74', fontWeight: 700 }}>
                    {analytics.due90} renewal{analytics.due90 === 1 ? '' : 's'} due within 90 days
                  </span>
                </>
              )}
              {analytics.coveredValue > 0 && (
                <>
                  <span className="wm-dot">•</span>
                  <span>
                    Covered Value: <strong>₹{analytics.coveredValue.toLocaleString('en-IN')}</strong>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="wm-hero-right">
          {/* Animated Coverage Ring */}
          <div className="wm-gauge" title={`${analytics.validActive} of ${analytics.totalAssets} assets currently under active warranty`}>
            <svg width="96" height="96" viewBox="0 0 96 96">
              <circle cx="48" cy="48" r={ringRadius} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="8" />
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke={ringColor}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
                transform="rotate(-90 48 48)"
                style={{ transition: 'stroke-dashoffset 0.9s cubic-bezier(0.22, 1, 0.36, 1)' }}
              />
            </svg>
            <div className="wm-gauge-center">
              <div className="wm-gauge-pct">
                <CountUp value={analytics.coveragePct} suffix="%" />
              </div>
              <div className="wm-gauge-lbl">Protected</div>
            </div>
          </div>

          <div className="wm-hero-actions">
            {analytics.due90 > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedBucket('due90');
                  setSelectedMonth(null);
                  setCurrentPage(1);
                }}
                className="wm-hero-btn wm-hero-btn-warn"
              >
                <AlertTriangle size={13} />
                <span>Due ≤90d ({analytics.due90})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="wm-hero-btn"
              title="Print Warranty Schedule"
            >
              <Printer size={13} />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="wm-hero-btn wm-hero-btn-solid"
              title="Export filtered schedule to CSV"
            >
              <Download size={13} />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Coverage Distribution Bar */}
      {analytics.totalAssets > 0 && (
        <div className="card wm-dist-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              <TrendingUp size={14} color="var(--primary)" />
              <span>Fleet Warranty Health Breakdown</span>
            </div>
            <button
              type="button"
              onClick={() => setShowInsights((v) => !v)}
              className="btn btn-ghost btn-xs"
              style={{ fontSize: '0.72rem', color: 'var(--primary)' }}
            >
              <BarChart3 size={13} />
              <span>{showInsights ? 'Hide Analytics' : 'Show Analytics'}</span>
            </button>
          </div>

          <div className="wm-stacked-bar">
            {stackedSegments.map((seg) => {
              const pct = (seg.count / analytics.totalAssets) * 100;
              const isSelected = selectedBucket === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  title={`${seg.label}: ${seg.count} asset(s) (${pct.toFixed(1)}%) — click to filter`}
                  onClick={() => {
                    setSelectedBucket(seg.id);
                    setSelectedMonth(null);
                    setCurrentPage(1);
                  }}
                  style={{
                    width: `${Math.max(pct, 1.5)}%`,
                    backgroundColor: seg.color,
                    opacity: selectedBucket === 'all' || isSelected ? 1 : 0.42,
                    border: 'none',
                    height: '100%',
                    cursor: 'pointer',
                    transition: 'opacity 0.2s ease, transform 0.2s ease',
                  }}
                />
              );
            })}
          </div>

          <div className="wm-legend">
            {stackedSegments.map((seg) => {
              const active = selectedBucket === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => {
                    setSelectedBucket(active ? 'all' : seg.id);
                    setSelectedMonth(null);
                    setCurrentPage(1);
                  }}
                  className={`wm-legend-item ${active ? 'is-active' : ''}`}
                >
                  <span className="wm-legend-dot" style={{ backgroundColor: seg.color }} />
                  <span>{seg.label}</span>
                  <strong>{seg.count}</strong>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive KPI Bucket Cards */}
      <div className="wm-kpi-grid">
        {[
          { id: 'all', label: 'Tracked Warranties', sub: 'With expiry date', count: analytics.totalRecorded, color: '#2563eb', icon: ShieldCheck },
          { id: '30d', label: 'Expiring ≤ 30 Days', sub: 'Immediate renewal', count: analytics.in30, color: '#ef4444', icon: ShieldAlert, pulse: analytics.in30 > 0 },
          { id: '60d', label: '31–60 Days Left', sub: 'Request OEM quotes', count: analytics.in60, color: '#f59e0b', icon: Clock },
          { id: '90d', label: '61–90 Days Left', sub: 'Plan AMC budget', count: analytics.in90, color: '#3b82f6', icon: Calendar },
          { id: 'active', label: 'Active (> 90 Days)', sub: 'Healthy coverage', count: analytics.active, color: '#10b981', icon: CheckCircle2 },
          { id: 'expired', label: 'Expired', sub: 'Action required', count: analytics.expired, color: '#e11d48', icon: XCircle },
          { id: 'none', label: 'No Warranty Date', sub: 'Add dates to track', count: analytics.missing, color: '#64748b', icon: ShieldOff },
        ].map((kpi) => {
          const Icon = kpi.icon;
          const isSelected = selectedBucket === kpi.id;
          return (
            <button
              key={kpi.id}
              type="button"
              onClick={() => {
                setSelectedBucket(kpi.id);
                setSelectedMonth(null);
                setCurrentPage(1);
              }}
              className={`wm-kpi-card ${isSelected ? 'is-selected' : ''}`}
              style={{ '--kpi-color': kpi.color }}
            >
              <div className="wm-kpi-top">
                <span className="wm-kpi-label">{kpi.label}</span>
                <div className="wm-kpi-icon">
                  <Icon size={15} />
                </div>
              </div>
              <div className="wm-kpi-value">
                <CountUp value={kpi.count} />
                {kpi.pulse && <span className="wm-critical-dot" title="Critical expirations!" />}
              </div>
              <div className="wm-kpi-sub">{kpi.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Dual Analytics Panel: 12-Month Expiration Forecast + Top OEMs */}
      {showInsights && (
        <div className="wm-insights-grid">
          {/* 12-Month Forecast */}
          <div className="card wm-panel">
            <div className="wm-panel-head">
              <div>
                <div className="wm-panel-title">
                  <Calendar size={15} color="var(--primary)" />
                  <span>12-Month Expiration Forecast</span>
                </div>
                <div className="wm-panel-sub">Click any month bar to inspect expiring assets</div>
              </div>
              {selectedMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMonth(null);
                    setCurrentPage(1);
                  }}
                  className="btn btn-ghost btn-xs"
                  style={{ color: 'var(--primary)' }}
                >
                  Clear Month
                </button>
              )}
            </div>

            <div className="wm-bars">
              {analytics.monthSlots.map((slot) => {
                const heightPct = slot.count > 0 ? Math.max(12, Math.round((slot.count / analytics.maxMonthCount) * 100)) : 3;
                const active = selectedMonth === slot.key;
                const barBg =
                  slot.count === 0
                    ? 'var(--border-subtle)'
                    : active
                      ? 'var(--primary)'
                      : slot.critical
                        ? '#ef4444'
                        : 'rgba(37, 99, 235, 0.72)';

                return (
                  <button
                    key={slot.key}
                    type="button"
                    disabled={slot.count === 0}
                    onClick={() => {
                      setSelectedMonth(active ? null : slot.key);
                      setSelectedBucket('all');
                      setCurrentPage(1);
                    }}
                    className={`wm-bar-col ${active ? 'is-active' : ''}`}
                    title={`${slot.fullLabel}: ${slot.count} expiring warranty(ies)`}
                  >
                    <span className="wm-bar-val" style={{ opacity: slot.count > 0 ? 1 : 0 }}>
                      {slot.count}
                    </span>
                    <div className="wm-bar-track">
                      <div
                        className="wm-bar-fill"
                        style={{ height: `${heightPct}%`, backgroundColor: barBg }}
                      />
                    </div>
                    <span className="wm-bar-lbl">{slot.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Top OEM / Vendor Risk Matrix */}
          <div className="card wm-panel">
            <div className="wm-panel-head">
              <div>
                <div className="wm-panel-title">
                  <Building2 size={15} color="var(--primary)" />
                  <span>Top OEMs &amp; Vendors</span>
                </div>
                <div className="wm-panel-sub">Click a vendor to filter covered assets</div>
              </div>
              {selectedVendor !== 'All' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVendor('All');
                    setCurrentPage(1);
                  }}
                  className="btn btn-ghost btn-xs"
                  style={{ color: 'var(--primary)' }}
                >
                  All Vendors
                </button>
              )}
            </div>

            {analytics.topVendors.length === 0 ? (
              <div style={{ padding: '2rem 0.5rem', textAlign: 'center', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                No warranty dates recorded yet. Add warranty end dates to assets to unlock OEM renewal insights.
              </div>
            ) : (
              <div className="wm-vendor-list">
                {analytics.topVendors.map((v) => {
                  const pct = Math.round((v.total / analytics.maxVendorTotal) * 100);
                  const active = selectedVendor === v.name;
                  return (
                    <button
                      key={v.name}
                      type="button"
                      onClick={() => {
                        setSelectedVendor(active ? 'All' : v.name);
                        setSelectedBucket('all');
                        setCurrentPage(1);
                      }}
                      className={`wm-vendor-row ${active ? 'is-active' : ''}`}
                    >
                      <div className="wm-vendor-meta">
                        <span className="wm-vendor-name">{v.name}</span>
                        <div className="wm-vendor-badges">
                          {v.expired > 0 && <span className="wm-mini-chip is-red">{v.expired} exp</span>}
                          {v.expiring > 0 && <span className="wm-mini-chip is-amber">{v.expiring} due</span>}
                          <strong style={{ fontSize: '0.78rem', color: 'var(--text-primary)' }}>{v.total}</strong>
                        </div>
                      </div>
                      <div className="wm-vendor-track">
                        <div className="wm-vendor-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter Bar & View Switcher */}
      <div className="card wm-filter-bar">
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: '10px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-faint)',
            }}
          />
          <input
            type="text"
            placeholder="Search Tag, S/N, Make, Model, Vendor..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            className="input-field"
            style={{ paddingLeft: '32px', paddingRight: searchTerm ? '32px' : '10px', fontSize: '0.82rem', height: '36px', width: '100%' }}
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setCurrentPage(1);
              }}
              style={{
                position: 'absolute',
                right: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                color: 'var(--text-faint)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                padding: 0,
              }}
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setCurrentPage(1);
            }}
            className="input-field"
            style={{ height: '34px', fontSize: '0.76rem', padding: '0 0.55rem', width: 'auto' }}
            aria-label="Filter by Category"
          >
            <option value="All">All Categories</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={selectedDeviceType}
            onChange={(e) => {
              setSelectedDeviceType(e.target.value);
              setCurrentPage(1);
            }}
            className="input-field"
            style={{ height: '34px', fontSize: '0.76rem', padding: '0 0.55rem', width: 'auto' }}
            aria-label="Filter by Device Type"
          >
            <option value="All">All Device Types</option>
            {deviceTypeOptions.map((dt) => (
              <option key={dt} value={dt}>{dt}</option>
            ))}
          </select>

          <select
            value={selectedPlant}
            onChange={(e) => {
              setSelectedPlant(e.target.value);
              setCurrentPage(1);
            }}
            className="input-field"
            style={{ height: '34px', fontSize: '0.76rem', padding: '0 0.55rem', width: 'auto' }}
            aria-label="Filter by Plant"
          >
            <option value="All">All Plants</option>
            {plantOptions.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          {/* Table / Card Grid / Timeline Switcher */}
          <div className="wm-view-toggle">
            <button
              type="button"
              onClick={() => {
                setViewMode('table');
                setCurrentPage(1);
              }}
              className={viewMode === 'table' ? 'is-active' : ''}
              title="Table View"
            >
              <List size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('cards');
                setCurrentPage(1);
              }}
              className={viewMode === 'cards' ? 'is-active' : ''}
              title="Card Grid View"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('timeline');
                setCurrentPage(1);
              }}
              className={viewMode === 'timeline' ? 'is-active' : ''}
              title="Chronological Timeline View"
            >
              <CalendarRange size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Active Filter Chips */}
      {hasActiveFilters && (
        <div className="wm-chips-bar">
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>Active Filters:</span>
          {selectedBucket !== 'all' && (
            <button type="button" className="wm-filter-chip" onClick={() => setSelectedBucket('all')}>
              {BUCKET_META[selectedBucket]?.label || selectedBucket} <X size={11} />
            </button>
          )}
          {selectedMonth && (
            <button type="button" className="wm-filter-chip" onClick={() => setSelectedMonth(null)}>
              Month: {analytics.monthSlots.find((m) => m.key === selectedMonth)?.fullLabel || selectedMonth} <X size={11} />
            </button>
          )}
          {selectedVendor !== 'All' && (
            <button type="button" className="wm-filter-chip" onClick={() => setSelectedVendor('All')}>
              Vendor: {selectedVendor} <X size={11} />
            </button>
          )}
          {selectedCategory !== 'All' && (
            <button type="button" className="wm-filter-chip" onClick={() => setSelectedCategory('All')}>
              Category: {selectedCategory} <X size={11} />
            </button>
          )}
          {selectedDeviceType !== 'All' && (
            <button type="button" className="wm-filter-chip" onClick={() => setSelectedDeviceType('All')}>
              Type: {selectedDeviceType} <X size={11} />
            </button>
          )}
          {selectedPlant !== 'All' && (
            <button type="button" className="wm-filter-chip" onClick={() => setSelectedPlant('All')}>
              Plant: {selectedPlant} <X size={11} />
            </button>
          )}
          {searchTerm && (
            <button type="button" className="wm-filter-chip" onClick={() => setSearchTerm('')}>
              “{searchTerm}” <X size={11} />
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-xs" onClick={resetAllFilters} style={{ color: '#ef4444', fontSize: '0.72rem' }}>
            Reset All
          </button>
        </div>
      )}

      {/* Results: Empty State */}
      {paginatedAssets.length === 0 ? (
        <div className="card" style={{ padding: '4rem 1.5rem', textAlign: 'center' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: 'var(--primary-light)',
              color: 'var(--primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 0.9rem',
            }}
          >
            <ShieldCheck size={28} />
          </div>
          <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            No assets match this warranty view
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.35rem', maxWidth: '420px', marginInline: 'auto' }}>
            {selectedBucket === 'all' && analytics.missing > 0
              ? `${analytics.missing} assets currently have no warranty end date recorded. Switch to "No Warranty Date" to add coverage dates.`
              : 'Try clearing a filter or switching to another expiration bucket.'}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', marginTop: '1rem', flexWrap: 'wrap' }}>
            {selectedBucket === 'all' && analytics.missing > 0 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setSelectedBucket('none');
                  setCurrentPage(1);
                }}
              >
                View {analytics.missing} Unrecorded Assets
              </button>
            )}
            {hasActiveFilters && (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetAllFilters}>
                Reset All Filters
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'timeline' ? (
        /* Chronological Warranty Expiration Timeline View */
        <div className="card wm-timeline-wrap">
          <div className="wm-timeline-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              <CalendarRange size={16} color="var(--primary)" />
              <span>Chronological Warranty Expiration Timeline</span>
            </div>
            <span className="wm-timeline-today-pill">
              <span className="wm-today-dot" />
              Today: {now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
            </span>
          </div>

          <div className="wm-timeline">
            {timelineGroups.map((group, gIdx) => {
              const showTodayBefore =
                !group.isPast &&
                group.key !== 'unrecorded' &&
                (gIdx === 0 || timelineGroups[gIdx - 1]?.isPast);

              return (
                <React.Fragment key={group.key}>
                  {showTodayBefore && (
                    <div className="wm-tl-today-row">
                      <div className="wm-tl-today-node" />
                      <div className="wm-tl-today-line">
                        <span>
                          Today — {now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} • Upcoming Expirations ↓
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="wm-tl-group">
                    <div className="wm-tl-group-head">
                      <div className="wm-tl-node" style={{ backgroundColor: group.tone, boxShadow: `0 0 0 4px ${group.tone}22` }} />
                      <div className="wm-tl-group-title" style={{ color: group.tone }}>
                        <span>{group.label}</span>
                        <span className="wm-tl-count" style={{ backgroundColor: `${group.tone}18`, color: group.tone }}>
                          {group.items.length} {group.items.length === 1 ? 'asset' : 'assets'}
                        </span>
                      </div>
                    </div>

                    <div className="wm-tl-items">
                      {group.items.map(({ asset, info }) => {
                        const badge = getBadgeForStatus(info);
                        const startLabel = formatDateShort(asset.warrantyStartDate || asset.purchaseDate);
                        const endLabel = formatDateShort(asset.warrantyEndDate);
                        const elapsedPct = info.status === 'none' ? 0 : info.status === 'expired' ? 100 : Math.max(0, Math.min(100, 100 - info.progress));

                        return (
                          <div key={asset._id || asset.id} className="wm-tl-item">
                            <div className="wm-tl-date-col">
                              <div className="wm-tl-date">{info.endDate ? endLabel : 'Unset'}</div>
                              <div className="wm-tl-subdate">{info.days !== null ? (info.days < 0 ? `${Math.abs(info.days)}d ago` : `in ${info.days}d`) : 'No expiry'}</div>
                            </div>

                            <div className="wm-tl-card" style={{ borderLeftColor: badge.bar }}>
                              <div className="wm-tl-card-head">
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
                                  <button
                                    type="button"
                                    onClick={() => onViewDetails && onViewDetails(asset, 'warranty')}
                                    className="wm-tag-btn"
                                  >
                                    {asset.assetNo || 'AST-N/A'}
                                  </button>
                                  <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                                    {asset.make} {asset.model}
                                  </span>
                                  {asset.sr && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopySerial(asset.sr)}
                                      title="Copy Serial Number"
                                      className="wm-tl-sr-chip"
                                    >
                                      <span>{asset.sr}</span>
                                      {copiedSerial === asset.sr ? <Check size={10} color="#10b981" /> : <Copy size={10} />}
                                    </button>
                                  )}
                                </div>
                                <span
                                  className="wm-status-pill"
                                  style={{ backgroundColor: badge.bg, color: badge.color }}
                                >
                                  {info.label}
                                </span>
                              </div>

                              {/* Lifespan Track: Start -> Today Pin -> Expiry */}
                              {info.status !== 'none' && (
                                <div className="wm-tl-life">
                                  <span className="wm-tl-life-lbl">{startLabel !== '—' ? startLabel : 'Start'}</span>
                                  <div className="wm-tl-life-track">
                                    <div
                                      className="wm-tl-life-elapsed"
                                      style={{ width: `${elapsedPct}%`, backgroundColor: badge.bar }}
                                    />
                                    {info.status !== 'expired' && (
                                      <span
                                        className="wm-tl-life-pin"
                                        style={{ left: `${elapsedPct}%`, borderColor: badge.bar }}
                                        title={`Today (${elapsedPct}% elapsed, ${info.progress}% remaining)`}
                                      />
                                    )}
                                  </div>
                                  <span className="wm-tl-life-lbl">{endLabel}</span>
                                </div>
                              )}

                              <div className="wm-tl-card-foot">
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                                  <span><strong style={{ color: 'var(--text-primary)' }}>{asset.userName || 'Unassigned'}</strong></span>
                                  <span>•</span>
                                  <span>{asset.plant || 'Baisgodam'}</span>
                                  <span>•</span>
                                  <span>{asset.vendor || asset.vendorName || asset.make || 'OEM Direct'}</span>
                                  {asset.warrantyDetails && (
                                    <>
                                      <span>•</span>
                                      <span>{asset.warrantyDetails}</span>
                                    </>
                                  )}
                                </div>

                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                                  <button
                                    type="button"
                                    onClick={() => onViewDetails && onViewDetails(asset, 'warranty')}
                                    className="btn btn-ghost btn-xs"
                                    title="View Asset & Warranty Terms"
                                  >
                                    <Eye size={13} />
                                    <span>Details</span>
                                  </button>
                                  {onEditAsset && (
                                    <button
                                      type="button"
                                      onClick={() => onEditAsset(asset)}
                                      className="btn btn-outline btn-xs"
                                    >
                                      <Edit size={12} />
                                      <span>{info.status === 'none' ? 'Add Warranty' : 'Extend'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'cards' ? (
        /* Modern Card Grid View */
        <div className="wm-card-grid">
          {paginatedAssets.map((asset) => {
            const info = getWarrantyInfo(asset);
            const badge = getBadgeForStatus(info);
            return (
              <div key={asset._id || asset.id} className="wm-asset-card" style={{ '--accent': badge.bar }}>
                <div className="wm-card-top">
                  <button
                    type="button"
                    onClick={() => onViewDetails && onViewDetails(asset, 'warranty')}
                    className="wm-tag-btn"
                  >
                    {asset.assetNo || 'AST-N/A'}
                  </button>
                  <span
                    className="wm-status-pill"
                    style={{ backgroundColor: badge.bg, color: badge.color }}
                  >
                    {info.label}
                  </span>
                </div>

                <div style={{ marginTop: '0.55rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                    {asset.make} {asset.model}
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                    {asset.deviceType || asset.category || 'Hardware'} • {asset.plant || 'Baisgodam'}
                  </div>
                </div>

                {/* Warranty Life Progress Bar */}
                <div style={{ marginTop: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.69rem', color: 'var(--text-muted)', marginBottom: '0.3rem' }}>
                    <span>Expiry: <strong style={{ color: 'var(--text-primary)' }}>{formatDateShort(asset.warrantyEndDate)}</strong></span>
                    <span>{info.status === 'none' ? 'Unset' : `${info.progress}% left`}</span>
                  </div>
                  <div className="wm-progress-track">
                    <div
                      className="wm-progress-fill"
                      style={{ width: `${info.status === 'none' ? 0 : Math.max(info.progress, info.status === 'expired' ? 100 : 4)}%`, backgroundColor: badge.bar }}
                    />
                  </div>
                </div>

                <div className="wm-card-meta">
                  <div>
                    <span className="wm-meta-lbl">Custodian</span>
                    <span className="wm-meta-val">{asset.userName || 'Unassigned'}</span>
                  </div>
                  <div>
                    <span className="wm-meta-lbl">OEM / Vendor</span>
                    <span className="wm-meta-val">{asset.vendor || asset.vendorName || asset.make || 'OEM Direct'}</span>
                  </div>
                </div>

                <div className="wm-card-actions">
                  <button
                    type="button"
                    onClick={() => onViewDetails && onViewDetails(asset, 'warranty')}
                    className="btn btn-ghost btn-xs"
                    style={{ flex: 1 }}
                  >
                    <Eye size={13} />
                    <span>Details</span>
                  </button>
                  {onEditAsset && (
                    <button
                      type="button"
                      onClick={() => onEditAsset(asset)}
                      className="btn btn-outline btn-xs"
                      style={{ flex: 1 }}
                    >
                      <Edit size={12} />
                      <span>{info.status === 'none' ? 'Add Warranty' : 'Extend'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Upgraded Table View */
        <div className="table-container">
          <div style={{ overflowX: 'auto' }}>
            <table className="table-modern wm-table-compact">
              <thead>
                <tr>
                  <th style={{ width: '44px', textAlign: 'center', whiteSpace: 'nowrap' }}>#</th>
                  <th onClick={() => handleSort('assetNo')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <span>Asset / Serial</span>
                      {getSortIcon('assetNo')}
                    </div>
                  </th>
                  <th onClick={() => handleSort('model')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <span>Hardware / Terms</span>
                      {getSortIcon('model')}
                    </div>
                  </th>
                  <th onClick={() => handleSort('plant')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <span>Custodian / Plant</span>
                      {getSortIcon('plant')}
                    </div>
                  </th>
                  <th onClick={() => handleSort('vendor')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <span>Vendor / OEM</span>
                      {getSortIcon('vendor')}
                    </div>
                  </th>
                  <th onClick={() => handleSort('warrantyEndDate')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <span>Expiry</span>
                      {getSortIcon('warrantyEndDate')}
                    </div>
                  </th>
                  <th onClick={() => handleSort('daysRemaining')} style={{ cursor: 'pointer', userSelect: 'none', minWidth: '145px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <span>Coverage Timeline</span>
                      {getSortIcon('daysRemaining')}
                    </div>
                  </th>
                  <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedAssets.map((asset, idx) => {
                  const info = getWarrantyInfo(asset);
                  const badge = getBadgeForStatus(info);

                  return (
                    <tr key={asset._id || asset.id}>
                      <td style={{ textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {(safePage - 1) * itemsPerPage + idx + 1}
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => onViewDetails && onViewDetails(asset, 'warranty')}
                          className="wm-tag-btn"
                        >
                          {asset.assetNo || 'AST-N/A'}
                        </button>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: 'var(--text-faint)', marginTop: '2px' }}>
                          <span style={{ maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {asset.sr || 'N/A'}
                          </span>
                          {asset.sr && (
                            <button
                              type="button"
                              onClick={() => handleCopySerial(asset.sr)}
                              title="Copy Serial"
                              style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-faint)', padding: '1px', display: 'inline-flex' }}
                            >
                              {copiedSerial === asset.sr ? <Check size={10} color="#10b981" /> : <Copy size={10} />}
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.8rem', lineHeight: 1.25 }}>
                          {asset.make} {asset.model}
                        </div>
                        <div style={{ fontSize: '0.69rem', color: 'var(--text-faint)', marginTop: '2px' }}>
                          {asset.warrantyDetails || asset.deviceType || 'Standard OEM Warranty'}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.25 }}>
                          {asset.userName || 'Unassigned'}
                        </div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-faint)', marginTop: '2px' }}>
                          {asset.plant || 'Baisgodam'} • {asset.department || 'General'}
                        </div>
                      </td>
                      <td style={{ fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
                        {asset.vendor || asset.vendorName || asset.make || 'OEM Direct'}
                      </td>
                      <td style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                        {formatDateShort(asset.warrantyEndDate)}
                      </td>
                      <td>
                        <span
                          className="wm-status-pill"
                          style={{ backgroundColor: badge.bg, color: badge.color }}
                        >
                          {info.label}
                        </span>
                        {info.status !== 'none' && (
                          <div className="wm-progress-track" style={{ marginTop: '0.3rem' }}>
                            <div
                              className="wm-progress-fill"
                              style={{
                                width: `${info.status === 'expired' ? 100 : Math.max(info.progress, 5)}%`,
                                backgroundColor: badge.bar,
                              }}
                            />
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <button
                            type="button"
                            onClick={() => onViewDetails && onViewDetails(asset, 'warranty')}
                            className="btn btn-ghost btn-xs"
                            title="View Asset & Warranty Terms"
                          >
                            <Eye size={13} />
                          </button>
                          {onEditAsset && (
                            <button
                              type="button"
                              onClick={() => onEditAsset(asset)}
                              className="btn btn-outline btn-xs"
                              title={info.status === 'none' ? 'Add Warranty Dates' : 'Extend / Update Warranty Dates'}
                            >
                              <Edit size={12} />
                              <span>{info.status === 'none' ? 'Add' : 'Extend'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination Bar */}
      {filteredAssets.length > 0 && (
        <div
          className="card"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0.75rem 1.15rem',
            marginTop: '0.85rem',
            fontSize: '0.78rem',
            color: 'var(--text-muted)',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <div>
            Showing{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {(safePage - 1) * itemsPerPage + 1}
            </strong>{' '}
            to{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {Math.min(safePage * itemsPerPage, filteredAssets.length)}
            </strong>{' '}
            of <strong style={{ color: 'var(--text-primary)' }}>{filteredAssets.length}</strong> items
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="btn btn-ghost btn-xs"
              style={{ opacity: safePage <= 1 ? 0.4 : 1 }}
            >
              Previous
            </button>
            <span style={{ padding: '0 0.5rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="btn btn-ghost btn-xs"
              style={{ opacity: safePage >= totalPages ? 0.4 : 1 }}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
