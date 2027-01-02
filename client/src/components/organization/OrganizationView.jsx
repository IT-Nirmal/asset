import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Mail,
  Phone,
  Search,
  Laptop,
  Plus,
  Edit3,
  Trash2,
  X,
  IdCard,
  LayoutGrid,
  List,
  Upload, ArrowUpDown, ArrowUp, ArrowDown,
  Eye,
  MapPin,
  Filter,
  RotateCcw,
} from 'lucide-react';
import BulkAddEmployeesModal from './BulkAddEmployeesModal';
import EmployeeProfileModal from './EmployeeProfileModal';
import DepartmentListTab from './DepartmentListTab';
import LocationListTab from './LocationListTab';
import VendorListTab from './VendorListTab';
import { AssignEmployeeIdModal, AddEmployeeModal, DeleteEmployeeModal } from './EmployeeModals';

import { getEmployeeAssets } from '../../utils/employeeAssets';
import { normalizeDepartmentName } from '../../utils/format';
import { compareSortValues } from '../../utils/tableSort';
import { COMPANY_PLANTS } from '../../constants/organization';

export default function OrganizationView({
  type = 'employees',
  employees = [],
  departments = [],
  locations = [],
  vendors = [],
  assets = [],
  globalSearch = '',
  onSuccess,
  onViewAsset,
  onAssign,
  onTransfer,
  onReturn,
  initialOpenBulkModal = false,
}) {
  const [searchTerm, setSearchTerm] = useState(globalSearch || '');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [locationFilter, setLocationFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [fleetFilter, setFleetFilter] = useState('All');
  const [accountTypeFilter, setAccountTypeFilter] = useState('All');
  const [deviceTypeFilter, setDeviceTypeFilter] = useState('All');
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState('asc');
  const [viewMode, setViewMode] = useState('grid');

  useEffect(() => {
    if (globalSearch !== undefined) setSearchTerm(globalSearch);
  }, [globalSearch]);

  // Modals state
  const [selectedEmpForId, setSelectedEmpForId] = useState(null);
  const [selectedEmpForAssetList, setSelectedEmpForAssetList] = useState(null);
  const [showAddEmpModal, setShowAddEmpModal] = useState(false);
  const [showBulkAddModal, setShowBulkAddModal] = useState(Boolean(initialOpenBulkModal));
  const [empToDelete, setEmpToDelete] = useState(null);

  useEffect(() => {
    if (initialOpenBulkModal) setShowBulkAddModal(true);
  }, [initialOpenBulkModal]);

  // Precompute employee -> assigned assets map once (O(E + A)) instead of scanning per card/filter
  const employeeAssetsMap = useMemo(() => {
    const map = new Map();
    employees.forEach((e) => {
      const key = e._id || e.employeeId || e.name;
      if (key) map.set(key, getEmployeeAssets(e, assets));
    });
    return map;
  }, [employees, assets]);

  // Filtered employees list
  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter((e) => {
      const empAssets = employeeAssetsMap.get(e._id || e.employeeId || e.name) || [];
      const assignedCount = empAssets.length;

      const matchesSearch =
        !q ||
        (e.name || '').toLowerCase().includes(q) ||
        (e.employeeId || '').toLowerCase().includes(q) ||
        (e.department || '').toLowerCase().includes(q) ||
        (e.location || '').toLowerCase().includes(q) ||
        (e.email || '').toLowerCase().includes(q) ||
        (e.designation || '').toLowerCase().includes(q) ||
        empAssets.some((a) =>
          (a.assetNo || '').toLowerCase().includes(q) ||
          (a.sr || '').toLowerCase().includes(q) ||
          (a.make || '').toLowerCase().includes(q) ||
          (a.model || '').toLowerCase().includes(q)
        );

      const matchesDept =
        departmentFilter === 'All' ||
        normalizeDepartmentName(e.department).toLowerCase() === normalizeDepartmentName(departmentFilter).toLowerCase();
      const matchesLocation =
        locationFilter === 'All' ||
        (e.location || '').trim().toLowerCase() === locationFilter.trim().toLowerCase();
      const matchesStatus = statusFilter === 'All' || (e.status || 'Active') === statusFilter;
      const matchesFleet =
        fleetFilter === 'All' ||
        (fleetFilter === 'With Hardware' && assignedCount > 0) ||
        (fleetFilter === 'No Hardware' && assignedCount === 0);
      const isHodSlot = Boolean(e.isHodAccount || e.designation === 'Department HOD Account');
      const matchesAccountType =
        accountTypeFilter === 'All' ||
        (accountTypeFilter === 'Staff' && !isHodSlot) ||
        (accountTypeFilter === 'HOD' && isHodSlot);
      const matchesDeviceType =
        deviceTypeFilter === 'All' ||
        empAssets.some((a) => (a.deviceType || '').trim() === deviceTypeFilter);

      return matchesSearch && matchesDept && matchesLocation && matchesStatus && matchesFleet && matchesAccountType && matchesDeviceType;
    });
  }, [employees, employeeAssetsMap, searchTerm, departmentFilter, locationFilter, statusFilter, fleetFilter, accountTypeFilter, deviceTypeFilter]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'hardwareCount' ? 'desc' : 'asc');
    }
  };

  const getSortIcon = (field) => {
    if (sortBy !== field) return <ArrowUpDown size={12} color="var(--text-faint)" />;
    return sortOrder === 'asc' ? <ArrowUp size={12} color="#38bdf8" /> : <ArrowDown size={12} color="#38bdf8" />;
  };

  const sortedEmployees = useMemo(() => {
    const getSortValue = (e) => {
      if (sortBy === 'hardwareCount') {
        return (employeeAssetsMap.get(e._id || e.employeeId || e.name) || []).length;
      }
      if (sortBy === 'department') return normalizeDepartmentName(e.department);
      if (sortBy === 'location') return e.location || '';
      if (sortBy === 'designation') return e.designation || 'Staff';
      if (sortBy === 'status') return e.status || 'Active';
      return e[sortBy] ?? '';
    };
    return [...filteredEmployees].sort((a, b) => compareSortValues(getSortValue(a), getSortValue(b), sortOrder));
  }, [filteredEmployees, employeeAssetsMap, sortBy, sortOrder]);

  const deviceTypeOptions = useMemo(() => {
    const set = new Set();
    assets.forEach((a) => {
      const dt = (a.deviceType || '').trim();
      if (dt) set.add(dt);
    });
    return Array.from(set).sort();
  }, [assets]);

  const totalEmployees = employees.length;
  const withHardwareCount = useMemo(
    () => employees.filter((e) => (employeeAssetsMap.get(e._id || e.employeeId || e.name) || []).length > 0).length,
    [employees, employeeAssetsMap]
  );
  const withIdCount = useMemo(() => employees.filter((e) => Boolean(e.employeeId && e.employeeId.trim())).length, [employees]);

  const deptList = useMemo(() => {
    const fromDepts = departments.map((d) => normalizeDepartmentName(d.name)).filter(Boolean);
    return Array.from(new Set(fromDepts)).sort();
  }, [departments]);

  const locationOptions = useMemo(() => {
    const map = new Map(); // lowercase -> { label, count }
    const addKey = (val) => {
      const clean = (val || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, { label: clean, count: 0 });
    };
    COMPANY_PLANTS.forEach(addKey);
    locations.forEach((l) => addKey(typeof l === 'object' ? l.name : l));
    employees.forEach((e) => {
      const clean = (e.location || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, { label: clean, count: 0 });
      map.get(key).count += 1;
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [locations, employees]);

  return (
    <div className="page-container">
      {/* 1. EMPLOYEES DIRECTORY */}
      {type === 'employees' && (() => {
        const hasActiveFilters =
          Boolean(searchTerm.trim()) ||
          departmentFilter !== 'All' ||
          locationFilter !== 'All' ||
          statusFilter !== 'All' ||
          fleetFilter !== 'All' ||
          accountTypeFilter !== 'All' ||
          deviceTypeFilter !== 'All';

        const resetAllFilters = () => {
          setSearchTerm('');
          setDepartmentFilter('All');
          setLocationFilter('All');
          setStatusFilter('All');
          setFleetFilter('All');
          setAccountTypeFilter('All');
          setDeviceTypeFilter('All');
        };

        return (
        <div>
          {/* Page Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.02em' }}>
                  Employees Directory
                </h1>
                <span className="badge badge-info">
                  {hasActiveFilters ? `${sortedEmployees.length} of ${totalEmployees}` : `${totalEmployees} Staff`}
                </span>
              </div>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.25rem', marginBottom: 0 }}>
                Manage staff identification IDs, plant assignments, custodian profiles, and hardware allocations.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setShowBulkAddModal(true)} className="btn btn-outline btn-sm">
                <Upload size={14} /> <span>Bulk Add Users</span>
              </button>
              <button type="button" onClick={() => setShowAddEmpModal(true)} className="btn btn-primary btn-sm">
                <Plus size={15} /> <span>Add Employee</span>
              </button>
            </div>
          </div>

          {/* KPI Summary Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.9rem', marginBottom: '1.25rem' }}>
            <div className="card" style={{ padding: '0.95rem 1.15rem', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div className="dash-kpi-icon" style={{ backgroundColor: 'rgba(99, 102, 241, 0.14)', color: '#6366f1', flexShrink: 0 }}>
                <Users size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Total Staff</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2 }}>{totalEmployees}</div>
              </div>
            </div>

            <div className="card" style={{ padding: '0.95rem 1.15rem', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div className="dash-kpi-icon" style={{ backgroundColor: 'rgba(2, 132, 199, 0.12)', color: '#0284c7', flexShrink: 0 }}>
                <IdCard size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>IDs Assigned</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#0284c7', lineHeight: 1.2 }}>{withIdCount} <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>/ {totalEmployees}</span></div>
              </div>
            </div>

            <div className="card" style={{ padding: '0.95rem 1.15rem', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div className="dash-kpi-icon" style={{ backgroundColor: 'var(--status-available-bg)', color: 'var(--status-available-text)', flexShrink: 0 }}>
                <Laptop size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Hardware Custody</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--status-available-text)', lineHeight: 1.2 }}>{withHardwareCount} <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>Staff</span></div>
              </div>
            </div>

            <div className="card" style={{ padding: '0.95rem 1.15rem', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <div className="dash-kpi-icon" style={{ backgroundColor: 'rgba(139, 92, 246, 0.12)', color: '#7c3aed', flexShrink: 0 }}>
                <Filter size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {hasActiveFilters ? 'Filtered Results' : 'Without Hardware'}
                </div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                  {hasActiveFilters ? sortedEmployees.length : totalEmployees - withHardwareCount}
                </div>
              </div>
            </div>
          </div>

          {/* Structured 2-Row Search & Filter Toolbar */}
          <div className="card" style={{ padding: '1rem 1.15rem', marginBottom: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {/* Row 1: Search + Reset + View Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: '1 1 280px', minWidth: 0 }}>
                <Search size={15} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-faint)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  placeholder="Search by name, employee ID, plant, department, email, or asset tag..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="form-control"
                  style={{ paddingLeft: '2.15rem', paddingRight: searchTerm ? '2.1rem' : '0.75rem', height: '38px', fontSize: '0.83rem' }}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'var(--text-faint)', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center' }}
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="btn btn-outline btn-sm"
                  style={{ height: '38px', whiteSpace: 'nowrap' }}
                >
                  <RotateCcw size={13} /> <span>Reset Filters</span>
                </button>
              )}

              <div className="dash-segmented" role="tablist" aria-label="View Mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'grid'}
                  onClick={() => setViewMode('grid')}
                  className={`dash-segmented-btn ${viewMode === 'grid' ? 'active-primary' : ''}`}
                >
                  <LayoutGrid size={14} /> <span>Cards</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'table'}
                  onClick={() => setViewMode('table')}
                  className={`dash-segmented-btn ${viewMode === 'table' ? 'active-primary' : ''}`}
                >
                  <List size={14} /> <span>Table</span>
                </button>
              </div>
            </div>

            {/* Row 2: Equal-Column Filter Dropdown Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Department</label>
                <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="form-select" style={{ height: '36px', fontSize: '0.8rem', padding: '0.35rem 2rem 0.35rem 0.65rem' }}>
                  <option value="All">All ({deptList.length})</option>
                  {deptList.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Plant / Location</label>
                <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} className="form-select" style={{ height: '36px', fontSize: '0.8rem', padding: '0.35rem 2rem 0.35rem 0.65rem' }} aria-label="Filter by Plant / Location">
                  <option value="All">All ({locationOptions.length})</option>
                  {locationOptions.map((loc) => (
                    <option key={loc.label} value={loc.label}>
                      {loc.label} ({loc.count})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Status</label>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="form-select" style={{ height: '36px', fontSize: '0.8rem', padding: '0.35rem 2rem 0.35rem 0.65rem' }}>
                  <option value="All">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Resigned">Resigned</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Hardware</label>
                <select value={fleetFilter} onChange={(e) => setFleetFilter(e.target.value)} className="form-select" style={{ height: '36px', fontSize: '0.8rem', padding: '0.35rem 2rem 0.35rem 0.65rem' }}>
                  <option value="All">All Staff</option>
                  <option value="With Hardware">With Hardware ({withHardwareCount})</option>
                  <option value="No Hardware">No Hardware ({totalEmployees - withHardwareCount})</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Account Type</label>
                <select value={accountTypeFilter} onChange={(e) => setAccountTypeFilter(e.target.value)} className="form-select" style={{ height: '36px', fontSize: '0.8rem', padding: '0.35rem 2rem 0.35rem 0.65rem' }} aria-label="Filter by account type">
                  <option value="All">All Accounts</option>
                  <option value="Staff">Staff Only</option>
                  <option value="HOD">HOD Common Slots</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Device Type</label>
                <select
                  value={deviceTypeFilter}
                  onChange={(e) => setDeviceTypeFilter(e.target.value)}
                  className="form-select"
                  style={{ height: '36px', fontSize: '0.8rem', padding: '0.35rem 2rem 0.35rem 0.65rem' }}
                  aria-label="Filter by Device Type"
                >
                  <option value="All">All Devices</option>
                  {deviceTypeOptions.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Employee Directory Display */}
          {sortedEmployees.length === 0 ? (
            <div className="card" style={{ padding: '3rem 1.5rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
              <Users size={36} color="var(--text-faint)" style={{ opacity: 0.6 }} />
              <div style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-primary)' }}>No employees match your filters</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Try clearing your search term or resetting the dropdown filters.</div>
              {hasActiveFilters && (
                <button type="button" onClick={resetAllFilters} className="btn btn-outline btn-sm" style={{ marginTop: '0.35rem' }}>
                  <RotateCcw size={13} /> <span>Reset All Filters</span>
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(305px, 1fr))', gap: '1rem' }}>
              {sortedEmployees.map((emp) => {
                const assignedAssets = employeeAssetsMap.get(emp._id || emp.employeeId || emp.name) || [];
                const assignedCount = assignedAssets.length;
                const isHodSlot = Boolean(emp.isHodAccount || emp.designation === 'Department HOD Account');
                return (
                  <div
                    key={emp._id || emp.employeeId}
                    className="card card-hoverable"
                    style={{
                      padding: '1.1rem 1.15rem',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '0.85rem',
                      borderColor: isHodSlot ? 'rgba(139, 92, 246, 0.35)' : undefined,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.65rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: isHodSlot ? 'linear-gradient(135deg, #7c3aed, #a855f7)' : 'linear-gradient(135deg, #4f46e5, #0284c7)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800, fontSize: '0.95rem', flexShrink: 0 }}>
                            {isHodSlot ? 'H' : (emp.name || 'E').charAt(0).toUpperCase()}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={emp.name}>
                              {emp.name}
                            </h3>
                            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', marginTop: '2px' }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {emp.designation && emp.designation !== 'N\\A' ? `${emp.designation} • ` : ''}{emp.department}
                              </span>
                              {isHodSlot && (
                                <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '0.08rem 0.38rem', borderRadius: '4px', backgroundColor: 'rgba(139, 92, 246, 0.14)', color: '#7c3aed' }}>
                                  HOD Slot
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <span className={`badge ${emp.status === 'Active' ? 'badge-available' : 'badge-maintenance'}`} style={{ flexShrink: 0 }}>
                          {emp.status || 'Active'}
                        </span>
                      </div>

                      <div style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.32rem', fontSize: '0.77rem', color: 'var(--text-muted)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontFamily: 'var(--font-mono)' }}>
                            <IdCard size={13} />
                            <strong style={{ color: 'var(--text-primary)' }}>{emp.employeeId || 'N/A'}</strong>
                          </span>
                          {emp.location && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.7rem', fontWeight: 600, padding: '0.12rem 0.48rem', borderRadius: 'var(--radius-full)', backgroundColor: 'var(--bg-surface-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}>
                              <MapPin size={11} /> {emp.location}
                            </span>
                          )}
                        </div>
                        {emp.email && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                            <Mail size={13} style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={emp.email}>{emp.email}</span>
                          </div>
                        )}
                        {emp.phone && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Phone size={13} style={{ flexShrink: 0 }} />
                            <span>{emp.phone}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', fontWeight: 500 }}>Assigned Hardware</span>
                        <span className={`badge ${assignedCount > 0 ? 'badge-info' : ''}`} style={assignedCount === 0 ? { backgroundColor: 'var(--bg-surface-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border-default)' } : undefined}>
                          {assignedCount} {assignedCount === 1 ? 'Device' : 'Devices'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: '0.45rem' }}>
                        <button type="button" onClick={() => setSelectedEmpForAssetList(emp)} className="btn btn-outline btn-xs" style={{ flex: 1 }}>
                          <Eye size={13} /> <span>View Profile</span>
                        </button>
                        <button type="button" onClick={() => setSelectedEmpForId(emp)} className="btn btn-ghost btn-icon btn-xs" title="Edit Profile">
                          <Edit3 size={14} />
                        </button>
                        {!isHodSlot && (
                          <button type="button" onClick={() => setEmpToDelete(emp)} className="btn btn-ghost btn-icon btn-xs" style={{ color: '#ef4444' }} title="Delete Employee">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="table-container">
              <div style={{ overflowX: 'auto' }}>
                <table className="table-modern" style={{ minWidth: '920px' }}>
                  <thead>
                    <tr>
                      <th style={{ width: '56px', textAlign: 'center', whiteSpace: 'nowrap' }}>Sr.</th>
                      <th onClick={() => handleSort('employeeId')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Employee ID</span>
                          {getSortIcon('employeeId')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('name')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Staff Name</span>
                          {getSortIcon('name')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('department')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Department</span>
                          {getSortIcon('department')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('location')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Plant / Location</span>
                          {getSortIcon('location')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('designation')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Designation</span>
                          {getSortIcon('designation')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('email')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Email</span>
                          {getSortIcon('email')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('status')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Status</span>
                          {getSortIcon('status')}
                        </div>
                      </th>
                      <th onClick={() => handleSort('hardwareCount')} style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <span>Hardware</span>
                          {getSortIcon('hardwareCount')}
                        </div>
                      </th>
                      <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedEmployees.map((emp, idx) => {
                      const assignedAssets = employeeAssetsMap.get(emp._id || emp.employeeId || emp.name) || [];
                      const isHodSlot = Boolean(emp.isHodAccount || emp.designation === 'Department HOD Account');
                      return (
                        <tr key={emp._id || emp.employeeId}>
                          <td style={{ textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>{idx + 1}</td>
                          <td style={{ whiteSpace: 'nowrap' }}><strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>{emp.employeeId || 'N/A'}</strong></td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{emp.name}</strong>
                            {isHodSlot && (
                              <span style={{ marginLeft: '0.4rem', fontSize: '0.62rem', fontWeight: 700, padding: '0.08rem 0.35rem', borderRadius: '4px', backgroundColor: 'rgba(139, 92, 246, 0.14)', color: '#7c3aed' }}>
                                HOD Slot
                              </span>
                            )}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>{emp.department}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {emp.location ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.72rem', fontWeight: 600, padding: '0.12rem 0.48rem', borderRadius: 'var(--radius-full)', backgroundColor: 'var(--bg-surface-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}>
                                <MapPin size={11} /> {emp.location}
                              </span>
                            ) : '—'}
                          </td>
                          <td style={{ whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>{emp.designation && emp.designation !== 'N\\A' ? emp.designation : 'Staff'}</td>
                          <td style={{ maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={emp.email || ''}>{emp.email || '—'}</td>
                          <td style={{ whiteSpace: 'nowrap' }}><span className={`badge ${emp.status === 'Active' ? 'badge-available' : 'badge-maintenance'}`}>{emp.status || 'Active'}</span></td>
                          <td style={{ whiteSpace: 'nowrap' }}><span className="badge badge-info">{assignedAssets.length} {assignedAssets.length === 1 ? 'Device' : 'Devices'}</span></td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: '0.3rem' }}>
                              <button type="button" onClick={() => setSelectedEmpForAssetList(emp)} className="btn btn-ghost btn-icon btn-xs" title="View Profile"><Eye size={14} /></button>
                              <button type="button" onClick={() => setSelectedEmpForId(emp)} className="btn btn-ghost btn-icon btn-xs" title="Edit"><Edit3 size={14} /></button>
                              {!isHodSlot && (
                                <button type="button" onClick={() => setEmpToDelete(emp)} className="btn btn-ghost btn-icon btn-xs" style={{ color: '#ef4444' }} title="Delete"><Trash2 size={14} /></button>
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
        </div>
        );
      })()}

      {/* 2. DEPARTMENTS TAB */}
      {type === 'departments' && (
        <DepartmentListTab departments={departments} employees={employees} assets={assets} onSuccess={onSuccess} />
      )}

      {/* 3. LOCATIONS TAB */}
      {type === 'locations' && (
        <LocationListTab locations={locations} assets={assets} onSuccess={onSuccess} />
      )}

      {/* 4. VENDORS TAB */}
      {type === 'vendors' && (
        <VendorListTab vendors={vendors} assets={assets} onSuccess={onSuccess} />
      )}

      {/* MODALS */}
      {selectedEmpForId && (
        <AssignEmployeeIdModal employee={selectedEmpForId} departments={departments} locations={locations} onClose={() => setSelectedEmpForId(null)} onSuccess={onSuccess} />
      )}

      {showAddEmpModal && (
        <AddEmployeeModal departments={departments} locations={locations} employees={employees} onClose={() => setShowAddEmpModal(false)} onSuccess={onSuccess} />
      )}

      {showBulkAddModal && (
        <BulkAddEmployeesModal departments={departments} locations={locations} employees={employees} onClose={() => setShowBulkAddModal(false)} onSuccess={onSuccess} />
      )}

      {selectedEmpForAssetList && (
        <EmployeeProfileModal
          employee={selectedEmpForAssetList}
          assets={assets}
          allEmployees={employees}
          onClose={() => setSelectedEmpForAssetList(null)}
          onViewAsset={(asset) => {
            setSelectedEmpForAssetList(null);
            if (onViewAsset) onViewAsset(asset);
          }}
          onSuccess={onSuccess}
        />
      )}

      {empToDelete && (
        <DeleteEmployeeModal employee={empToDelete} assignedCount={getEmployeeAssets(empToDelete, assets).length} onClose={() => setEmpToDelete(null)} onSuccess={onSuccess} />
      )}
    </div>
  );
}
