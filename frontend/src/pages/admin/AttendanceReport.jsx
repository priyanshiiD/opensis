import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Check, Download, Send, Users, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { useDepartments } from '../../context/DepartmentContext';
import academicConfig from '../../../../shared/academicConfig.json';
import attendanceConfig from '../../../../shared/attendanceConfig.json';

const formatPercentage = value => value == null ? '—' : `${Number(value).toFixed(1)}%`;
const displayYear = value => `${value}${value === 1 ? 'st' : value === 2 ? 'nd' : value === 3 ? 'rd' : 'th'} year`;

function MetricCard({ title, value, note, tone = 'slate' }) {
  const tones = {
    slate: 'border-slate-200 bg-white text-slate-800',
    red: 'border-red-200 bg-red-50 text-red-700',
    blue: 'border-blue-200 bg-blue-50 text-blue-700',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  };
  return (
    <div className={`rounded-2xl border p-4 ${tones[tone]}`}>
      <p className="text-sm opacity-80">{title}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      <p className="mt-1 text-xs opacity-75">{note}</p>
    </div>
  );
}

function BarChart({ title, description, items, labelFor, countFor, color = 'bg-primary-600' }) {
  const maximum = Math.max(1, ...items.map(countFor));
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold text-slate-800">{title}</h2>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
      {items.length ? (
        <div className="mt-5 space-y-4">
          {items.map((item, index) => {
            const count = countFor(item);
            return (
              <div key={`${labelFor(item)}-${index}`}>
                <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-slate-700">{labelFor(item)}</span>
                  <span className="shrink-0 font-semibold text-slate-800">{count}</span>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${labelFor(item)}: ${count} detained students`}>
                  <div className={`h-full rounded-full ${color}`} style={{ width: `${(count / maximum) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No approved attendance to compare yet.</p>
      )}
    </section>
  );
}

function statusLabel(status) {
  return ({
    approved: 'Approved',
    preparing: 'Preparing report...',
    pending: 'Waiting for review',
    rejected: 'Correction requested',
    missing: 'Not submitted',
    unassigned: 'No faculty assigned',
    'batches-not-configured': 'Lab batches not configured',
  })[status] || status;
}

function StatusPill({ status }) {
  const style = status === 'approved'
    ? 'bg-emerald-100 text-emerald-700'
    : status === 'pending' || status === 'preparing'
      ? 'bg-blue-100 text-blue-700'
      : status === 'rejected' || status === 'missing'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-slate-100 text-slate-600';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}>{statusLabel(status)}</span>;
}

async function downloadErrorMessage(error) {
  const data = error.response?.data;
  if (data instanceof Blob) {
    const text = await data.text();
    try {
      return JSON.parse(text).message || error.message;
    } catch (parseError) {
      if (!(parseError instanceof SyntaxError)) throw parseError;
    }
  }
  return data?.message || error.message;
}

export default function AttendanceReport() {
  const { sessions, selectedSession } = useAuth();
  const { departmentOptions } = useDepartments();
  const initialSemester = 1;
  const [session, setSession] = useState(selectedSession || '');
  const [department, setDepartment] = useState('');
  const [year, setYear] = useState('1');
  const [semester, setSemester] = useState(String(initialSemester));
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [reviewingId, setReviewingId] = useState('');
  const [rejectingId, setRejectingId] = useState('');
  const [rejectionRemark, setRejectionRemark] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const semesterOptions = academicConfig.SEMESTERS_BY_YEAR[year] || [];
  const filters = useMemo(() => ({
    session,
    department,
    year,
    semester,
  }), [session, department, year, semester]);

  useEffect(() => {
    if (!session && selectedSession) setSession(selectedSession);
  }, [session, selectedSession]);

  useEffect(() => {
    if (!session || !year || !semester) {
      setReport(null);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setReport(null);
    api.get('/admin/attendance/report', { params: filters })
      .then(({ data }) => { if (active) setReport(data.data); })
      .catch(error => {
        if (active) toast.error(error.response?.data?.message || 'Could not load attendance report');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, refreshKey]);

  const review = async (submission, status) => {
    const remark = status === 'rejected' ? rejectionRemark.trim() : '';
    if (status === 'rejected' && !remark) {
      toast.error('Please write what the faculty should correct.');
      return;
    }
    setReviewingId(submission.submissionId);
    try {
      await api.patch('/admin/attendance/submissions/review', {
        submissionId: submission.submissionId,
        status,
        remark,
      });
      toast.success(status === 'approved' ? 'Attendance approved' : 'Attendance returned for correction');
      setRejectingId('');
      setRejectionRemark('');
      setRefreshKey(value => value + 1);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not review this submission');
    } finally {
      setReviewingId('');
    }
  };

  const downloadReport = async () => {
    setExporting(true);
    try {
      const response = await api.get('/admin/attendance/export', { params: filters, responseType: 'blob' });
      const disposition = response.headers['content-disposition'] || '';
      const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || `Semester_Attendance_S${semester}.xlsx`;
      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(await downloadErrorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const publishDetention = async () => {
    if (!report?.canPublish || !report.detentionList.length) return;
    if (!window.confirm(`Publish the approved semester detention list for ${report.filters.department || 'all departments'}?`)) return;
    setPublishing(true);
    try {
      const { data } = await api.post('/admin/attendance/detention/publish', null, { params: filters });
      toast.success(`Detention list published for ${data.data.studentsNotified} students`);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not publish the detention list');
    } finally {
      setPublishing(false);
    }
  };

  const summary = report?.summary;
  const submissionSummary = report?.submissionSummary;
  const pendingSubmissions = report?.submissions.filter(item => item.status !== 'approved') || [];
  const departmentBars = [...(report?.departmentStats || [])]
    .sort((left, right) => right.detainedStudents - left.detainedStudents);
  const subjectBars = [...(report?.subjectStats || [])]
    .sort((left, right) => right.detainedStudents - left.detainedStudents)
    .slice(0, 8);
  const visibleStudents = (report?.students || []).filter(student => (
    `${student.enrollmentNo} ${student.studentName}`.toLowerCase().includes(studentSearch.toLowerCase())
  ));

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-primary-50 p-3 text-primary-700"><BarChart3 className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Attendance & Detention</h1>
            <p className="mt-1 text-sm text-slate-500">Approve faculty reports, review semester attendance, and publish the final list.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={downloadReport} disabled={!report?.canPublish || exporting} className="btn-secondary disabled:opacity-50">
            <Download className="h-4 w-4" />{exporting ? 'Preparing Excel...' : 'Download semester Excel'}
          </button>
          <button type="button" onClick={publishDetention} disabled={!report?.canPublish || !report?.detentionList.length || publishing} className="btn-primary disabled:opacity-50">
            <Send className="h-4 w-4" />{publishing ? 'Publishing...' : 'Publish detention list'}
          </button>
        </div>
      </header>

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="label">Academic session
          <select className="input mt-1" value={session} onChange={event => setSession(event.target.value)}>
            <option value="">Select session</option>
            {sessions.map(item => <option key={item} value={item}>{item}</option>)}
            {session && !sessions.includes(session) && <option value={session}>{session}</option>}
          </select>
        </label>
        <label className="label">Department
          <select className="input mt-1" value={department} onChange={event => setDepartment(event.target.value)}>
            <option value="">All departments</option>
            {departmentOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="label">Year
          <select className="input mt-1" value={year} onChange={event => {
            const nextYear = event.target.value;
            setYear(nextYear);
            setSemester(String((academicConfig.SEMESTERS_BY_YEAR[nextYear] || [])[0] || ''));
          }}>
            {academicConfig.YEARS.map(item => <option key={item} value={String(item)}>{displayYear(item)}</option>)}
          </select>
        </label>
        <label className="label">Semester
          <select className="input mt-1" value={semester} onChange={event => setSemester(event.target.value)}>
            {semesterOptions.map(item => <option key={item} value={String(item)}>Semester {item}</option>)}
          </select>
        </label>
      </section>

      {loading && (
        <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-700">Updating this semester’s report…</div>
      )}

      {!session ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Choose an academic session to continue.</div>
      ) : report && (
        <>
          <div className={`rounded-2xl border p-4 ${report.canPublish ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-800">
                  {report.canPublish ? 'All faculty reports are approved' : 'This is a partial report'}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {submissionSummary.approved} of {submissionSummary.expected} monthly reports approved.
                  {submissionSummary.preparing ? ` ${submissionSummary.preparing} preparing.` : ''}
                  {submissionSummary.pending ? ` ${submissionSummary.pending} waiting for review.` : ''}
                  {submissionSummary.rejected ? ` ${submissionSummary.rejected} need correction.` : ''}
                  {submissionSummary.missing ? ` ${submissionSummary.missing} not submitted.` : ''}
                </p>
              </div>
              {!report.canPublish && <StatusPill status="pending" />}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard title="Students in this semester" value={summary.totalStudents} note={`${summary.studentsWithAttendance} have approved attendance`} />
            <MetricCard title="Students detained" value={summary.detainedStudents} note={`Below ${attendanceConfig.DETENTION_THRESHOLD_PERCENT}% in at least one subject`} tone="red" />
            <MetricCard title="Overall attendance" value={formatPercentage(summary.overallAttendancePercentage)} note={`${summary.totalPresent} present out of ${summary.totalMarked} recorded`} tone="blue" />
            <MetricCard title="Reports approved" value={`${submissionSummary.approved}/${submissionSummary.expected}`} note={`${submissionSummary.completionPercent}% complete`} tone={report.canPublish ? 'green' : 'slate'} />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <BarChart
              title="Detained students by department"
              description="Each student is counted once per department if any subject is below the threshold."
              items={departmentBars}
              labelFor={item => item.label}
              countFor={item => item.detainedStudents}
              color="bg-red-500"
            />
            <BarChart
              title="Detained students by subject"
              description="Showing subjects with the most students below 75%."
              items={subjectBars}
              labelFor={item => `${item.department} · ${item.code || item.name}`}
              countFor={item => item.detainedStudents}
              color="bg-amber-500"
            />
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-slate-800">Faculty monthly submissions</h2>
                  <p className="mt-1 text-sm text-slate-500">Approve a report to include it in semester calculations. Rejecting unlocks it for correction.</p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <StatusPill status="pending" /><StatusPill status="rejected" /><StatusPill status="missing" />
                </div>
              </div>
            </div>
            {pendingSubmissions.length ? (
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr><th className="px-4 py-3">Month</th><th className="px-4 py-3">Department / subject</th><th className="px-4 py-3">Faculty / batch</th><th className="px-4 py-3">Status / action</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingSubmissions.map(item => (
                      <tr key={item.scopeKey} className="align-top">
                        <td className="px-4 py-3 font-medium text-slate-700">{item.month}</td>
                        <td className="px-4 py-3">
                          <span className="font-semibold">{item.department} · {item.itemCode}</span>
                          <span className="block text-xs text-slate-500">{item.itemName}{item.batch ? ` · Batch ${item.batch}` : ''}</span>
                        </td>
                        <td className="px-4 py-3">{item.facultyName || 'Faculty not assigned'}</td>
                        <td className="min-w-[220px] px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill status={item.status} />
                            {item.status === 'pending' && (
                              <>
                                <button type="button" onClick={() => review(item, 'approved')} disabled={reviewingId === item.submissionId} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                                  <Check className="h-3.5 w-3.5" />Approve
                                </button>
                                {rejectingId !== item.submissionId && (
                                  <button type="button" onClick={() => { setRejectingId(item.submissionId); setRejectionRemark(''); }} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700">
                                    <X className="h-3.5 w-3.5" />Request correction
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                          {item.reviewRemark && <p className="mt-2 text-xs text-red-700">{item.reviewRemark}</p>}
                          {rejectingId === item.submissionId && (
                            <div className="mt-3 space-y-2">
                              <textarea className="input min-h-20" maxLength={500} value={rejectionRemark} onChange={event => setRejectionRemark(event.target.value)} placeholder="Tell faculty what to correct" />
                              <div className="flex gap-2">
                                <button type="button" onClick={() => review(item, 'rejected')} disabled={reviewingId === item.submissionId} className="btn-primary bg-red-600 hover:bg-red-700 disabled:opacity-50">Send back</button>
                                <button type="button" onClick={() => setRejectingId('')} className="btn-secondary">Cancel</button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex items-center gap-3 p-5 text-sm text-slate-600">
                <Users className="h-5 w-5 text-slate-400" />
                {submissionSummary.expected ? 'No reports are waiting for review. Check missing or returned reports above.' : 'No faculty assignments found for this semester.'}
              </div>
            )}
          </section>

          <details className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <summary className="cursor-pointer px-5 py-4 font-semibold text-slate-800">Student attendance preview ({summary.totalStudents})</summary>
            <div className="border-t border-slate-100 p-4">
              <label className="mb-3 block max-w-sm text-sm font-medium text-slate-600">Find a student
                <input className="input mt-1" value={studentSearch} onChange={event => setStudentSearch(event.target.value)} placeholder="Name or roll number" />
              </label>
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr><th className="px-4 py-3">Roll No.</th><th className="px-4 py-3">Student</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Overall</th><th className="px-4 py-3">Below 75% in</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleStudents.map(student => (
                      <tr key={student.studentId}>
                        <td className="px-4 py-3 font-medium">{student.enrollmentNo || '—'}</td>
                        <td className="px-4 py-3">{student.studentName}</td>
                        <td className="px-4 py-3">{student.department} · {displayYear(student.year)}</td>
                        <td className="px-4 py-3">{student.overall.percentage == null ? 'No approved attendance' : formatPercentage(student.overall.percentage)}</td>
                        <td className="px-4 py-3 text-red-700">{student.detainedSubjects.map(subject => subject.code || subject.name).join(', ') || '—'}</td>
                      </tr>
                    ))}
                    {!visibleStudents.length && <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-500">No students match this search.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </details>

          {!report.canPublish && (
            <p className="text-sm text-slate-500">Excel download and detention publication unlock after every required monthly report is approved.</p>
          )}
          {report.canPublish && !report.detentionList.length && (
            <p className="text-sm text-emerald-700">All reports are approved, and no student is below the detention threshold.</p>
          )}
        </>
      )}
    </div>
  );
}
