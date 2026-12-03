import React, { useState } from 'react';
import { Building2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { useDepartments } from '../../context/DepartmentContext';

export default function AdminDepartments() {
  const {
    departments,
    loading,
    error,
    createDepartment,
    deleteDepartment,
    restoreDepartment,
    refreshDepartments,
  } = useDepartments();
  const [allDepartments, setAllDepartments] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [mutatingCode, setMutatingCode] = useState('');

  const loadAllDepartments = async () => {
    setListLoading(true);
    setListError('');
    try {
      const { data } = await api.get('/admin/departments');
      setAllDepartments(data.data.departments || []);
    } catch (requestError) {
      setListError(requestError.response?.data?.message || 'Failed to load departments.');
    } finally {
      setListLoading(false);
    }
  };

  React.useEffect(() => {
    loadAllDepartments();
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const departmentName = name.trim().replace(/\s+/g, ' ');
    if (!departmentName) {
      toast.error('Enter a department name.');
      return;
    }

    setSaving(true);
    try {
      const department = await createDepartment(departmentName);
      setName('');
      await loadAllDepartments();
      toast.success(`${department.name} added and is now available across the portal.`);
    } catch (requestError) {
      // The API interceptor displays request errors globally.
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (department) => {
    if (!window.confirm(`Remove ${department.name} from department selectors? Departments with linked records cannot be removed.`)) return;
    setMutatingCode(department.code);
    try {
      await deleteDepartment(department.code);
      await loadAllDepartments();
      toast.success(`${department.name} removed from department selectors.`);
    } catch (requestError) {
      // The API interceptor displays request errors globally.
    } finally {
      setMutatingCode('');
    }
  };

  const handleRestore = async (department) => {
    setMutatingCode(department.code);
    try {
      await restoreDepartment(department.code);
      await loadAllDepartments();
      toast.success(`${department.name} restored.`);
    } catch (requestError) {
      // The API interceptor displays request errors globally.
    } finally {
      setMutatingCode('');
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Departments</h1>
        <p className="mt-1 text-sm text-slate-500">Add a department once. A unique code is generated automatically, and the department becomes available throughout the portal.</p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-800">Add department</h2>
        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <label className="sr-only" htmlFor="department-name">Department name</label>
          <input
            id="department-name"
            className="input flex-1"
            type="text"
            maxLength={100}
            value={name}
            onChange={event => setName(event.target.value)}
            placeholder="e.g. Artificial Intelligence"
            required
          />
          <button type="submit" className="btn-primary inline-flex items-center justify-center gap-2" disabled={saving}>
            <Plus className="h-4 w-4" />
            {saving ? 'Adding...' : 'Add department'}
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-800">Available departments</h2>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{departments.length} active</span>
        </div>
        {loading || listLoading ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading departments...</p>
        ) : error || listError ? (
          <div className="py-8 text-center">
            <p role="alert" className="text-sm text-rose-600">{error || listError}</p>
            <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => { refreshDepartments(); loadAllDepartments(); }}>Retry</button>
          </div>
        ) : allDepartments.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {allDepartments.map(department => (
              <li key={department._id || department.code} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Building2 className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-slate-800">{department.name}</span>
                  <span className="block truncate text-xs text-slate-400">
                    {department.code} · {department.isActive === false
                      ? 'Removed'
                      : department.references?.length
                        ? `In use by ${department.references.join(', ')}`
                        : 'Active'}
                  </span>
                </span>
                {(department.isActive === false || department.canDelete) && (
                  <button
                    type="button"
                    className={`ml-auto rounded-lg p-2 disabled:opacity-50 ${department.isActive === false ? 'text-emerald-600 hover:bg-emerald-50' : 'text-rose-500 hover:bg-rose-50'}`}
                    disabled={mutatingCode === department.code}
                    onClick={() => department.isActive === false ? handleRestore(department) : handleDelete(department)}
                    aria-label={department.isActive === false ? `Restore ${department.name}` : `Remove ${department.name}`}
                    title={department.isActive === false ? 'Restore department' : 'Remove department'}
                  >
                    {department.isActive === false ? <RotateCcw className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-slate-500">No departments are available yet.</p>
        )}
      </section>
    </div>
  );
}