import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from '../api/axios';
import { setDepartmentDirectory } from '../constants/departments';
import { useAuth } from './AuthContext';

const DepartmentContext = createContext(null);

export function DepartmentProvider({ children }) {
  const { user } = useAuth();
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [readyFor, setReadyFor] = useState('');
  const userKey = user?._id || user?.id || user?.email || user?.role || '';

  const loadDepartments = useCallback(async () => {
    if (!user) {
      setDepartments([]);
      setDepartmentDirectory([]);
      setError('');
      setLoading(false);
      setReadyFor('');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/departments');
      const next = data.data.departments || [];
      setDepartments(next);
      setDepartmentDirectory(next);
      setError('');
    } catch (requestError) {
      const message = requestError.response?.data?.message || 'Failed to load departments.';
      setDepartments([]);
      setDepartmentDirectory([]);
      setError(message);
    } finally {
      setLoading(false);
      setReadyFor(userKey);
    }
  }, [user, userKey]);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  const createDepartment = useCallback(async (name) => {
    const { data } = await api.post('/admin/departments', { name });
    const created = data.data.department;
    const next = [...departments.filter(item => item.code !== created.code), created]
      .sort((left, right) => left.name.localeCompare(right.name));
    setDepartments(next);
    setDepartmentDirectory(next);
    return created;
  }, [departments]);

  const deleteDepartment = useCallback(async (code) => {
    const { data } = await api.delete(`/admin/departments/${encodeURIComponent(code)}`);
    await loadDepartments();
    return data.data.department;
  }, [loadDepartments]);

  const restoreDepartment = useCallback(async (code) => {
    const { data } = await api.patch(`/admin/departments/${encodeURIComponent(code)}/restore`);
    await loadDepartments();
    return data.data.department;
  }, [loadDepartments]);

  const value = useMemo(() => ({
    departments,
    departmentOptions: departments.map(department => ({
      value: department.code,
      label: department.name,
    })),
    loading,
    error,
    createDepartment,
    deleteDepartment,
    restoreDepartment,
    refreshDepartments: loadDepartments,
  }), [departments, loading, error, createDepartment, deleteDepartment, restoreDepartment, loadDepartments]);

  if (user && readyFor !== userKey) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        {loading ? 'Loading departments...' : 'Preparing department data...'}
      </div>
    );
  }

  return <DepartmentContext.Provider value={value}>{children}</DepartmentContext.Provider>;
}

export function useDepartments() {
  const context = useContext(DepartmentContext);
  if (!context) throw new Error('useDepartments must be used within a DepartmentProvider.');
  return context;
}