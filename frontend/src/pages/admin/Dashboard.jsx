import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useReactToPrint } from 'react-to-print';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { BookOpen, Bell, GraduationCap, UserCheck, ArrowRight, Upload, BarChart3, MessageSquare, Printer, RefreshCw } from 'lucide-react';

const adminTasks = [
  ['/admin/bulk-upload-students', 'Upload students', 'Add many student records from Excel.', Upload],
  ['/admin/results', 'Manage results', 'Check submissions and publish results.', BarChart3],
  ['/admin/feedback', 'Review feedback', 'See student feedback and analytics.', MessageSquare],
  ['/admin/notices', 'Create notice', 'Share an important update.', Bell],
];

function StatCard({ title, value, icon: Icon, color, link }) {
  return (
    <Link to={link || '#'} className="card hover:shadow-md transition-shadow group">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-slate-500 font-medium">{title}</p>
          <p className="text-3xl font-bold text-slate-800 mt-1">{value ?? '—'}</p>
        </div>
        <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${color}`}>
          <Icon className="w-6 h-6 text-white" />
        </div>
      </div>
      <div className="mt-3 flex items-center gap-1 text-xs text-slate-500 group-hover:text-primary-600">
        Open {title.toLowerCase()} <ArrowRight className="w-3 h-3" />
      </div>
    </Link>
  );
}

function DistributionChart({ title, description, items, total, color = 'bg-primary-600' }) {
  const maximum = Math.max(1, ...items.map(item => Number(item.count) || 0));
  return (
    <section className="rounded-xl border border-slate-200 p-4 print:break-inside-avoid print:border-slate-300">
      <h3 className="font-semibold text-slate-800">{title}</h3>
      <p className="mt-1 text-xs text-slate-500">{description}</p>
      {items.length ? (
        <div className="mt-4 space-y-3">
          {items.map(item => (
            <div key={item.label}>
              <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-slate-700">{item.label}</span>
                <span className="shrink-0 text-right tabular-nums text-slate-800">
                  <strong className="font-semibold">{Number(item.count).toLocaleString('en-IN')}</strong>
                  <span className="ml-2 text-xs text-slate-500">{total ? `${((item.count / total) * 100).toFixed(1)}%` : '0.0%'}</span>
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100 print:border print:border-slate-300" role="img" aria-label={`${item.label}: ${item.count} (${total ? ((item.count / total) * 100).toFixed(1) : '0.0'} percent)`}>
                <div
                  className={`h-full rounded-full ${color}`}
                  style={{ width: `${Math.max(0, ((Number(item.count) || 0) / maximum) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-500">No records to summarize yet.</p>
      )}
    </section>
  );
}

const reportPrintStyles = `
  @page { size: A4 landscape; margin: 12mm; }
  @media print {
    html, body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    section { break-inside: avoid; page-break-inside: avoid; }
  }
`;

export default function AdminDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [report, setReport] = useState(null);
  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(true);
  const [reportError, setReportError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const reportRef = useRef(null);
  const printReport = useReactToPrint({
    content: () => reportRef.current,
    documentTitle: 'SGSITS-Institution-Analytics-Report',
    pageStyle: reportPrintStyles,
  });

  useEffect(() => {
    let active = true;
    api.get('/admin/stats')
      .then(({ data }) => { if (active) setStats(data.data); })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    api.get('/admin/notices')
      .then(({ data }) => { if (active) setNotices(data.data.notices.slice(0, 5)); })
      .catch(() => { if (active) setLoadError(true); });
    api.get('/admin/dashboard-report')
      .then(({ data }) => { if (active) setReport(data.data); })
      .catch(error => {
        if (active) setReportError(error.response?.data?.message || 'Analytics report could not be loaded.');
      })
      .finally(() => { if (active) setReportLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Welcome, {user?.profile?.firstName} 👋</h1>
        <p className="text-slate-500 text-sm mt-1">See important counts, open common admin tasks, and review recent notices.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard title="Total students" value={loading ? '…' : stats?.students} icon={GraduationCap} color="bg-indigo-500" link="/admin/students" />
        <StatCard title="Faculty members" value={loading ? '…' : stats?.faculty} icon={UserCheck} color="bg-emerald-500" link="/admin/faculty" />
        <StatCard title="Subjects" value={loading ? '…' : stats?.subjects} icon={BookOpen} color="bg-amber-500" link="/admin/subjects" />
        <StatCard title="Notices" value={loading ? '…' : stats?.notices} icon={Bell} color="bg-rose-500" link="/admin/notices" />
      </div>

      {loadError && <div className="mb-6 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><RefreshCw className="mt-0.5 h-4 w-4 flex-shrink-0" /><div><p className="font-semibold">Some dashboard information could not be loaded.</p><p className="mt-1 text-xs">Please refresh the page and try again.</p></div></div>}

      <section className="mb-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-800">Institution analytics report</h2>
            <p className="mt-1 text-sm text-slate-500">A concise snapshot of student, faculty, and academic-program distribution.</p>
          </div>
          <button type="button" onClick={printReport} disabled={!report || reportLoading} className="btn-secondary">
            <Printer className="h-4 w-4" />Print analytics report
          </button>
        </div>

        {reportLoading ? (
          <div className="card text-sm text-slate-500">Preparing institution analytics…</div>
        ) : reportError ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{reportError}</div>
        ) : report ? (
          <div ref={reportRef} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
            <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b-2 border-primary-700 pb-4 print:mb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary-700">Shri G. S. Institute of Technology and Science · Indore</p>
                <h3 className="mt-1 text-xl font-bold text-slate-900">Institution analytics report</h3>
                <p className="mt-1 text-xs text-slate-500">Institution-wide snapshot · based on records currently available in the ERP</p>
              </div>
              <div className="text-left text-xs text-slate-500 sm:text-right">
                <p className="font-semibold text-slate-700">Generated</p>
                <p>{new Date(report.generatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
              </div>
            </header>

            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 print:grid-cols-5">
              <div className="rounded-xl bg-indigo-50 p-3 print:border print:border-slate-200 print:bg-white">
                <p className="text-xs text-slate-600">Students</p>
                <p className="mt-1 text-xl font-bold text-indigo-800">{report.totals.students.toLocaleString('en-IN')}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3 print:border print:border-slate-200 print:bg-white">
                <p className="text-xs text-slate-600">Faculty</p>
                <p className="mt-1 text-xl font-bold text-emerald-800">{report.totals.faculty.toLocaleString('en-IN')}</p>
              </div>
              <div className="rounded-xl bg-sky-50 p-3 print:border print:border-slate-200 print:bg-white">
                <p className="text-xs text-slate-600">Active departments</p>
                <p className="mt-1 text-xl font-bold text-sky-800">{report.totals.departments.toLocaleString('en-IN')}</p>
              </div>
              <div className="rounded-xl bg-amber-50 p-3 print:border print:border-slate-200 print:bg-white">
                <p className="text-xs text-slate-600">Subjects &amp; labs</p>
                <p className="mt-1 text-xl font-bold text-amber-800">{(report.totals.subjects + report.totals.labs).toLocaleString('en-IN')}</p>
                <p className="mt-1 text-[10px] text-slate-500">{report.totals.subjects.toLocaleString('en-IN')} subjects · {report.totals.labs.toLocaleString('en-IN')} labs</p>
              </div>
              <div className="rounded-xl bg-violet-50 p-3 print:border print:border-slate-200 print:bg-white">
                <p className="text-xs text-slate-600">Sections</p>
                <p className="mt-1 text-xl font-bold text-violet-800">{report.totals.sections.toLocaleString('en-IN')}</p>
              </div>
            </div>

            <section className="mb-5 rounded-xl border border-primary-100 bg-primary-50/60 p-4 print:break-inside-avoid print:bg-white">
              <h3 className="text-sm font-semibold text-slate-800">Key findings</h3>
              <div className="mt-2 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                <p>
                  Largest student department:{' '}
                  <strong>{report.studentsByDepartment[0]?.label || 'No data'}</strong>
                  {report.studentsByDepartment[0] && ` · ${report.studentsByDepartment[0].count.toLocaleString('en-IN')} students`}
                </p>
                <p>
                  Largest student year:{' '}
                  <strong>{report.studentsByYear.reduce((largest, item) => item.count > (largest?.count || 0) ? item : largest, null)?.label || 'No data'}</strong>
                  {report.studentsByYear.length > 0 && ` · ${Math.max(...report.studentsByYear.map(item => item.count)).toLocaleString('en-IN')} students`}
                </p>
              </div>
            </section>

            <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
              <DistributionChart
                title="Students by department"
                description={`Enrollment distribution · ${report.totals.students.toLocaleString('en-IN')} students total`}
                items={report.studentsByDepartment}
                total={report.totals.students}
                color="bg-indigo-500"
              />
              <DistributionChart
                title="Students by year"
                description={`Enrollment distribution · ${report.totals.students.toLocaleString('en-IN')} students total`}
                items={report.studentsByYear}
                total={report.totals.students}
                color="bg-sky-500"
              />
              <DistributionChart
                title="Faculty by department"
                description={`Faculty distribution · ${report.totals.faculty.toLocaleString('en-IN')} faculty total`}
                items={report.facultyByDepartment}
                total={report.totals.faculty}
                color="bg-emerald-500"
              />
            </div>
            <p className="mt-4 border-t border-slate-100 pt-3 text-[10px] text-slate-400">
              This report summarizes current database records; percentages are calculated against the corresponding institution-wide total.
            </p>
          </div>
        ) : null}
      </section>

      <div className="card mb-6">
        <div className="mb-4"><h2 className="font-semibold text-slate-800">Common admin tasks</h2><p className="mt-1 text-xs text-slate-500">Choose what you want to do next.</p></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {adminTasks.map(([link, title, description, Icon]) => <Link key={link} to={link} className="flex min-h-[108px] flex-col rounded-xl border border-slate-200 p-4 transition hover:border-primary-300 hover:bg-primary-50/50"><Icon className="mb-3 h-5 w-5 text-primary-600" /><span className="text-sm font-semibold text-slate-800">{title}</span><span className="mt-1 text-xs text-slate-500">{description}</span></Link>)}
        </div>
      </div>

      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <div><h2 className="font-semibold text-slate-800">Recent notices</h2><p className="mt-1 text-xs text-slate-500">The latest messages shared with your institution.</p></div>
          <Link to="/admin/notices" className="min-h-[44px] px-2 pt-3 text-sm text-primary-600 hover:underline">View all</Link>
        </div>
        {notices.length === 0 ? (
          <div className="py-8 text-center"><Bell className="mx-auto mb-2 h-8 w-8 text-slate-300" /><p className="font-medium text-slate-700">No notices yet</p><p className="mt-1 text-sm text-slate-500">Create a notice when you need to share an update.</p></div>
        ) : (
          <div className="space-y-3">
            {notices.map(n => (
              <div key={n._id} className="flex items-start gap-3 p-3 rounded-lg bg-slate-50">
                <Bell className="w-4 h-4 text-slate-400 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-800">{n.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{new Date(n.createdAt).toLocaleDateString()} · <span className="capitalize">{n.audience}</span></p>
                </div>
                {n.isPinned && <span className="badge-indigo ml-auto flex-shrink-0">Pinned</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
