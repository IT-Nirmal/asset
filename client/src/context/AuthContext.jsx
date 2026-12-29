import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';

const AuthContext = createContext(null);

export const DEFAULT_ADMIN = {
  name: 'IT Administrator',
  username: 'admin',
  email: 'admin@vitromed.com',
  role: 'Super Admin',
  department: 'IT Infrastructure',
};

export const DEFAULT_SITES = [
  { code: 'Baisgodam', label: 'Baisgodam (22 Godam)', shortCode: 'BGD' },
  { code: 'Sitapura', label: 'Sitapura', shortCode: 'SIT' },
];

const getAuthStorage = () => {
  if (typeof window === 'undefined') return null;
  if (localStorage.getItem('itam_token')) return localStorage;
  if (sessionStorage.getItem('itam_token')) return sessionStorage;
  return null;
};

const readAuthItem = (key) => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(key) ?? sessionStorage.getItem(key);
};

const clearAllAuthStorage = () => {
  if (typeof window === 'undefined') return;
  for (const store of [localStorage, sessionStorage]) {
    store.removeItem('itam_user');
    store.removeItem('itam_token');
    store.removeItem('itam_active_page');
    store.removeItem('itam_active_plant');
  }
};

export function AuthProvider({ children }) {
  // Session starts unverified (user = null) until confirmed by backend /api/auth/me
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => readAuthItem('itam_token') || null);
  const [initializing, setInitializing] = useState(() => Boolean(readAuthItem('itam_token')));
  const [loading, setLoading] = useState(false);
  const [activePlantState, setActivePlantState] = useState(() => {
    if (typeof window === 'undefined') return 'ALL';
    return readAuthItem('itam_active_plant') || 'ALL';
  });

  // Validate and restore session from backend /api/auth/me
  const refreshProfile = useCallback(async () => {
    const activeStore = getAuthStorage();
    const currentToken = activeStore ? activeStore.getItem('itam_token') : null;
    if (!currentToken) {
      setUser(null);
      setToken(null);
      setInitializing(false);
      return null;
    }

    try {
      const res = await api.getMe();
      if (res && res.success && res.user) {
        const updatedUser = res.user;
        setUser(updatedUser);
        setToken(currentToken);
        activeStore.setItem('itam_user', JSON.stringify(updatedUser));
        if (updatedUser.role !== 'Super Admin') {
          const lockedSite = updatedUser.site || 'Baisgodam';
          setActivePlantState(lockedSite);
          activeStore.setItem('itam_active_plant', lockedSite);
        }
        return updatedUser;
      } else {
        // Invalid response payload from server
        await logout();
      }
    } catch (err) {
      // Backend connection failure, 401 Unauthorized, 403 Forbidden, or expired token
      // Fail securely: do not create or preserve an authenticated session
      await logout();
    } finally {
      setInitializing(false);
    }
    return null;
  }, []);

  useEffect(() => {
    const savedToken = readAuthItem('itam_token');
    if (savedToken) {
      refreshProfile();
    } else {
      setInitializing(false);
    }
  }, [refreshProfile]);

  const login = async (email, password, rememberMe = false) => {
    setLoading(true);
    try {
      const res = await api.login(email, password, Boolean(rememberMe));
      if (res && res.success) {
        if (!res.user || !res.token) {
          throw new Error('Invalid authentication response from server.');
        }
        clearAllAuthStorage();
        const targetStore = rememberMe ? localStorage : sessionStorage;
        setUser(res.user);
        setToken(res.token);
        targetStore.setItem('itam_user', JSON.stringify(res.user));
        targetStore.setItem('itam_token', res.token);
        if (res.user.role !== 'Super Admin') {
          const lockedSite = res.user.site || 'Baisgodam';
          setActivePlantState(lockedSite);
          targetStore.setItem('itam_active_plant', lockedSite);
        } else {
          const saved = 'ALL';
          setActivePlantState(saved);
          targetStore.setItem('itam_active_plant', saved);
        }
        return { success: true, user: res.user };
      }
      throw new Error(res?.message || 'Login failed');
    } catch (err) {
      setUser(null);
      setToken(null);
      clearAllAuthStorage();
      throw err;
    } finally {
      setLoading(false);
      setInitializing(false);
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {}
    setUser(null);
    setToken(null);
    clearAllAuthStorage();
    setActivePlantState('ALL');
    setInitializing(false);
  };

  const isAuthenticated = Boolean(user && token);
  const normalizedRole = user?.role === 'Super Admin'
    ? 'Super Admin'
    : user?.role === 'Admin' || user?.role === 'IT Admin'
    ? 'Admin'
    : 'User';

  const isSuperAdmin = normalizedRole === 'Super Admin';
  const isAdmin = normalizedRole === 'Super Admin' || normalizedRole === 'Admin';
  const isUserOnly = normalizedRole === 'User';

  const availableSites = Array.isArray(user?.availableSites) && user.availableSites.length > 0
    ? user.availableSites
    : DEFAULT_SITES;
  const userSite = user?.site || 'Baisgodam';
  // Server strictly enforces site for non-Super Admins; UI mirrors the exact lock.
  const activePlant = isSuperAdmin ? (activePlantState || 'ALL') : userSite;
  const isAllPlantsView = isSuperAdmin && activePlant === 'ALL';

  const setActivePlant = useCallback(
    (nextPlant) => {
      if (!isSuperAdmin) return;
      const val = nextPlant || 'ALL';
      setActivePlantState(val);
      if (typeof window !== 'undefined') {
        const activeStore = getAuthStorage() || localStorage;
        activeStore.setItem('itam_active_plant', val);
      }
    },
    [isSuperAdmin]
  );

  /**
   * Reusable Granular Permission Checking Engine
   * @param {string} moduleName - e.g. "Employees", "Asset Master", "Inventory", "Audit Trail", etc.
   * @param {string} action - "VIEW" | "CREATE" | "UPDATE" | "DELETE" | "EXPORT" | "IMPORT" | "APPROVE" | "MANAGE"
   */
  const hasPermission = useCallback(
    (moduleName, action = 'VIEW') => {
      if (!isAuthenticated) return false;
      if (isSuperAdmin) return true;

      const userPerms = user?.permissions;
      if (!userPerms) {
        // Fallback role heuristics
        if (isAdmin) {
          if (moduleName === 'System Settings') return action === 'VIEW';
          if (moduleName === 'User Management') return ['VIEW', 'CREATE', 'UPDATE'].includes(action);
          return true;
        }
        if (isUserOnly) {
          if (['Dashboard', 'Asset Master', 'Inventory'].includes(moduleName) && action === 'VIEW') return true;
          if (['Asset Allocation', 'Asset Transfer'].includes(moduleName) && ['VIEW', 'APPROVE'].includes(action)) return true;
          if (moduleName === 'Employee Profile' && ['VIEW', 'UPDATE'].includes(action)) return true;
          if (moduleName === 'Maintenance' && ['VIEW', 'CREATE'].includes(action)) return true;
          if (moduleName === 'Audit Trail' && action === 'VIEW') return true;
          return false;
        }
        return false;
      }

      const modActions = userPerms[moduleName] || [];
      return modActions.includes(action) || modActions.includes('MANAGE');
    },
    [isAuthenticated, isSuperAdmin, isAdmin, isUserOnly, user?.permissions]
  );

  // High-level capability convenience flags
  const canManageUsers = isSuperAdmin || (isAdmin && hasPermission('User Management', 'VIEW'));
  const canManageMasterSettings = isSuperAdmin || hasPermission('System Settings', 'UPDATE');
  const canViewAuditLogs = isSuperAdmin || isAdmin || hasPermission('Audit Trail', 'VIEW');
  const canExportAuditLogs = isSuperAdmin || hasPermission('Audit Trail', 'EXPORT');
  const canManageAssets = isSuperAdmin || hasPermission('Asset Master', 'CREATE') || hasPermission('Asset Master', 'UPDATE');
  const canManageEmployees = isSuperAdmin || hasPermission('Employees', 'CREATE') || hasPermission('Employees', 'UPDATE');
  const canManageInward = isSuperAdmin || hasPermission('Inward Register', 'CREATE') || hasPermission('Inward Register', 'UPDATE');
  const canManageTransfers = isSuperAdmin || hasPermission('Asset Transfer', 'CREATE') || hasPermission('Asset Transfer', 'APPROVE');
  const canManageMaintenance = isSuperAdmin || hasPermission('Maintenance', 'UPDATE') || hasPermission('Maintenance', 'MANAGE');

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        initializing,
        isAuthenticated,
        role: normalizedRole,
        login,
        logout,
        refreshProfile,
        hasPermission,
        isSuperAdmin,
        isAdmin,
        isUserOnly,
        availableSites,
        userSite,
        activePlant,
        setActivePlant,
        isAllPlantsView,
        canManageUsers,
        canManageMasterSettings,
        canViewAuditLogs,
        canExportAuditLogs,
        canManageAssets,
        canManageEmployees,
        canManageInward,
        canManageTransfers,
        canManageMaintenance,
      }}
    >
      {initializing ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100vh',
            backgroundColor: 'var(--bg-canvas)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                border: '3px solid var(--primary)',
                borderTopColor: 'transparent',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite',
              }}
            />
            <span
              style={{
                color: 'var(--text-muted)',
                fontSize: '14px',
                fontFamily: 'var(--font-sans)',
                fontWeight: 500,
                letterSpacing: '0.02em',
              }}
            >
              Verifying session...
            </span>
          </div>
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
export default AuthContext;