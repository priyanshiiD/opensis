import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Download, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import TimetableGrid from '../../components/TimetableGrid';
import TimetableSettingsDialog from '../../components/TimetableSettingsDialog';
import { useAuth } from '../../context/AuthContext';
import { useDepartments } from '../../context/DepartmentContext';
import { getDepartmentLabel } from '../../constants/departments';
import academicConfig from '../../../../shared/academicConfig.json';
import roomConfig from '../../../../shared/roomConfig.json';
import { TIMETABLE_MESSAGES } from '../../constants/timetableMessages';
import { downloadAdminTimetablePdf } from '../../utils/downloadTimetablePdf';
import { getLabStartSlots } from '../../utils/timetableSchedule';
import defaultTimetableSettings from '../../constants/timetableSlots';

const DAYS = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
];
const cloneSettings = settings => JSON.parse(JSON.stringify(settings));
const formatTime = value => {
  const [hours, minutes] = value.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
};
const emptyForm = (day = 1, startSlot = 1) => ({
  subject: '',
  faculty: '',
  faculties: [],
  building: '',
  roomNo: '',
  batch: '',
  days: [day],
  daySlots: { [day]: startSlot },
});

const roomIdentity = room => {
  if (!room) return { building: '', roomNo: '' };
  if (room.building && room.roomNo) return { building: room.building, roomNo: room.roomNo };
  const match = String(room.name || '').match(/^(ATC|LT)[-_ ]?(\d{3})$/i);
  return match ? { building: match[1].toUpperCase(), roomNo: match[2] } : { building: '', roomNo: '' };
};

const signaturePreviewUrl = imageUrl => {
  if (/^https?:\/\//i.test(api.defaults.baseURL || '') && imageUrl) {
    return new URL(imageUrl, api.defaults.baseURL).toString();
  }
  return imageUrl;
};

export default function ManageTimetable() {
  const { selectedSession, selectedTerm } = useAuth();
  const { departmentOptions } = useDepartments();
  const [options, setOptions] = useState({ subjects: [], rooms: [], faculty: [] });
  const [academicYear, setAcademicYear] = useState(selectedSession || '');
  const [term, setTerm] = useState(selectedTerm || (new Date().getMonth() >= 6 ? 'july-december' : 'january-june'));
  const [department, setDepartment] = useState('');
  const [year, setYear] = useState('');
  const [semester, setSemester] = useState('');
  const [sectionName, setSectionName] = useState('');
  const [section, setSection] = useState(null);
  const [sectionBatches, setSectionBatches] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);
  const [showSettingsDialog, setShowSettingsDialog] = useState(false);
  const [settingsFocusPeriod, setSettingsFocusPeriod] = useState(null);
  const [conflicts, setConflicts] = useState([]);
  const [batchDraft, setBatchDraft] = useState('');
  const [showAllFaculty, setShowAllFaculty] = useState(false);
  const [hodDepartments, setHodDepartments] = useState([]);
  const [hodDepartmentsLoading, setHodDepartmentsLoading] = useState(true);
  const [hodDepartmentsError, setHodDepartmentsError] = useState('');
  const [hodDepartment, setHodDepartment] = useState('');
  const [hodFile, setHodFile] = useState(null);
  const [firstYearHodFile, setFirstYearHodFile] = useState(null);
  const [firstYearHodSignature, setFirstYearHodSignature] = useState(null);
  const [hodUploading, setHodUploading] = useState(false);
  const [timetableSettings, setTimetableSettings] = useState(() => cloneSettings(defaultTimetableSettings));
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  const selectedSection = section;
  const selectedSubject = options.subjects.find(subject => subject._id === form.subject);
  const isLab = selectedSubject?.type === 'lab';
  const roomOptions = options.rooms.filter(room => !isLab || room.type === 'lab' || roomConfig.ROOM_TYPES[`${room.building}-${room.roomNo}`] === 'lab');
  const roomNumbers = form.building ? roomConfig.ROOMS_BY_BUILDING[form.building] || [] : [];
  const selectedRoom = roomOptions.find(room => room.building === form.building && room.roomNo === form.roomNo);

  useEffect(() => {
    if (!showModal || !selectedSection?._id || !form.subject || !selectedRoom?._id || (isLab ? form.faculties.length === 0 : !form.faculty)) {
      if (showModal) setConflicts([]);
      return undefined;
    }

    const entries = (editingEntry ? [editingEntry.day] : form.days).map(day => ({
      section: section._id,
      subject: form.subject,
      faculty: isLab ? (form.faculties[0] || form.faculty) : form.faculty,
      faculties: isLab ? form.faculties : [form.faculty],
      subjectType: selectedSubject?.subjectType || 'Subject',
      showAllFaculty,
      room: selectedRoom._id,
      batch: isLab ? (form.batch || null) : null,
      day,
      startSlot: Number(form.daySlots[day]),
      slotCount: isLab ? 2 : 1,
      academicYear,
      semester: Number(semester),
      excludeId: editingEntry?._id,
    }));

    let cancelled = false;
    const timeoutId = window.setTimeout(() => {
      api.post('/timetable/validate', { entries })
        .then(({ data }) => {
          if (!cancelled) {
            const nextErrors = (data.data?.errors || []).map(item =>
              item.day ? `Day ${item.day}: ${item.message}` : item.message
            );
            setConflicts(nextErrors);
          }
        })
        .catch(error => {
          if (!cancelled) {
            const serverErrors = error.response?.data?.errors || [{ message: error.response?.data?.message }];
            setConflicts(serverErrors.filter(Boolean).map(item =>
              item.day ? `Day ${item.day}: ${item.message}` : item.message
            ));
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [
    showModal,
    selectedSection?._id,
    form.subject,
    form.faculty,
    form.faculties,
    form.building,
    form.roomNo,
    form.batch,
    form.days,
    form.daySlots,
    selectedRoom?._id,
    selectedSubject?.subjectType,
    isLab,
    showAllFaculty,
    editingEntry?._id,
    editingEntry?.day,
    academicYear,
    semester,
  ]);

  const filteredSubjects = useMemo(() => options.subjects.filter(subject => {
    if (!selectedSection) return true;
    return (!subject.branch || subject.branch === selectedSection.department) && (!subject.semester || subject.semester === Number(semester));
  }), [options.subjects, selectedSection, semester]);
  const assignedFaculty = useMemo(() => {
    if (!selectedSubject) return [];
    if (selectedSubject.assignedFacultyUserIds && selectedSubject.assignedFacultyUserIds.length > 0) {
      const allowedIds = new Set(selectedSubject.assignedFacultyUserIds.map(String));
      return options.faculty.filter(faculty => allowedIds.has(String(faculty._id)));
    }
    if (selectedSubject.facultyId) {
      return options.faculty.filter(faculty => String(faculty.facultyProfileId) === String(selectedSubject.facultyId));
    }
    return [];
  }, [selectedSubject, options.faculty]);
  const facultyChoices = showAllFaculty ? options.faculty : assignedFaculty;

  const years = academicConfig.YEARS;
  const semesters = useMemo(() => {
    const list = year ? academicConfig.SEMESTERS_BY_YEAR[String(year)] || [] : [];
    const parity = term === 'july-december' ? 1 : 0;
    return list.filter(value => value % 2 === parity);
  }, [year, term]);
  const sections = year ? academicConfig.SECTIONS_BY_YEAR[String(year)] || [] : [];
  const academicYears = useMemo(
    () => Array.from(new Set([...academicConfig.ACADEMIC_YEARS, selectedSession].filter(Boolean))).sort(),
    [selectedSession]
  );
  const filterSelectionComplete = Boolean(academicYear && department && year && semester && sectionName);
  const filtersReady = Boolean(filterSelectionComplete && section?._id);

  const loadEntries = async () => {
    if (!filtersReady) {
      setEntries([]);
      return;
    }
    const { data } = await api.get('/timetable', { params: { academicYear, section: section._id, semester } });
    setEntries(data.data.entries || []);
  };

  useEffect(() => {
    api.get('/timetable/options').then(({ data }) => {
      const next = data.data;
      setOptions(next);
    }).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    setSettingsLoaded(false);
    setSettingsError('');
    setTimetableSettings(cloneSettings(defaultTimetableSettings));
    if (!department || !year) return () => { active = false; };

    api.get('/timetable/settings', { params: { department, year } })
      .then(({ data }) => {
        if (!active) return;
        setTimetableSettings(data.data.settings);
        setSettingsLoaded(true);
      })
      .catch(error => {
        if (!active) return;
        const message = error.response?.status === 404
          ? 'The configured backend does not have the timetable settings API yet. Restart or redeploy the backend, then refresh.'
          : error.response?.data?.message || 'Failed to load timetable settings';
        setSettingsError(message);
        toast.error(message);
      });
    return () => { active = false; };
  }, [department, year]);

  useEffect(() => {
    setHodDepartmentsLoading(true);
    setHodDepartmentsError('');
    api.get('/admin/hod-signatures')
      .then(({ data }) => {
        setHodDepartments(data.data.departments || []);
        setFirstYearHodSignature(data.data.firstYearSignature || null);
      })
      .catch(error => {
        const message = error.response?.status === 404
          ? 'The configured backend does not have the HOD signature API yet. Restart or redeploy the backend, then refresh.'
          : error.response?.data?.message || 'Failed to load departments';
        setHodDepartmentsError(message);
      })
      .finally(() => setHodDepartmentsLoading(false));
  }, []);

  useEffect(() => {
    loadEntries().catch(() => toast.error('Failed to load timetable'));
  }, [filtersReady, section?._id, academicYear, semester]);

  useEffect(() => {
    if (!filterSelectionComplete) return undefined;
    let cancelled = false;
    api.post('/sections/resolve', { department, year: Number(year), sectionName })
      .then(({ data }) => {
        if (!cancelled) {
          setSection(data.data.section);
          setSectionBatches(data.data.section.batches || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSection(null);
          toast.error('Section resolve failed');
        }
      });
    return () => { cancelled = true; };
  }, [filterSelectionComplete, academicYear, department, year, semester, sectionName]);

  useEffect(() => {
    if (!selectedTerm) return;
    setTerm(selectedTerm);
    setSemester('');
    setSectionName('');
    setSection(null);
    setSectionBatches([]);
  }, [selectedTerm]);

  const resetFromAcademicYear = value => {
    setAcademicYear(value);
    setDepartment('');
    setYear('');
    setSemester('');
    setSectionName('');
    setSection(null);
    setSectionBatches([]);
  };

  const resetFromDepartment = value => {
    setDepartment(value);
    setYear('');
    setSemester('');
    setSectionName('');
    setSection(null);
    setSectionBatches([]);
  };

  const resetFromYear = value => {
    setYear(value);
    setSemester('');
    setSectionName('');
    setSection(null);
    setSectionBatches([]);
  };

  const resetFromTerm = value => {
    setTerm(value);
    setSemester('');
    setSectionName('');
    setSection(null);
    setSectionBatches([]);
  };

  const resetFromSemester = value => {
    setSemester(value);
    setSectionName('');
    setSection(null);
    setSectionBatches([]);
  };

  const resolveSelectedSection = value => {
    setSectionName(value);
    setSection(null);
    setSectionBatches([]);
  };

  const openCreate = (day = 1, startSlot = 1) => {
    setEditingEntry(null);
    setConflicts([]);
    setShowAllFaculty(false);
    setForm(emptyForm(day, startSlot));
    setShowModal(true);
  };

  const openPeriodSettings = period => {
    setSettingsFocusPeriod(period || null);
    setShowSettingsDialog(true);
  };

  const openEdit = entry => {
    setEditingEntry(entry);
    setConflicts([]);
    setShowAllFaculty(false);
    const entryFaculties = Array.isArray(entry.faculties) && entry.faculties.length > 0
      ? entry.faculties.map(f => f?._id || f)
      : (entry.faculty ? [entry.faculty?._id || entry.faculty] : []);
    setForm({
      subject: entry.subject?._id || entry.subject,
      faculty: entry.faculty?._id || entry.faculty || entryFaculties[0] || '',
      faculties: entryFaculties,
      ...roomIdentity(entry.room),
      batch: entry.batch || '',
      days: [Number(entry.day)],
      daySlots: { [entry.day]: Number(entry.startSlot || entry.slots?.[0]) },
    });
    setShowModal(true);
  };

  const closeModal = () => {
    if (!saving) setShowModal(false);
  };

  const setDaySlot = (day, value) => setForm(current => ({ ...current, daySlots: { ...current.daySlots, [day]: Number(value) } }));

  const toggleDay = day => setForm(current => {
    const days = current.days.includes(day) ? current.days.filter(value => value !== day) : [...current.days, day].sort();
    return { ...current, days: days.length ? days : [day], daySlots: { ...current.daySlots, [day]: current.daySlots[current.days[0]] || 1 } };
  });

  const handleSubjectChange = subjectId => {
    const nextSubject = options.subjects.find(item => item._id === subjectId);
    const nextIsLab = nextSubject?.type === 'lab';
    let defaultFaculty = '';
    let defaultFaculties = [];
    if (nextSubject) {
      const allowedIds = nextSubject.assignedFacultyUserIds && nextSubject.assignedFacultyUserIds.length > 0
        ? new Set(nextSubject.assignedFacultyUserIds.map(String))
        : (nextSubject.facultyId ? new Set(options.faculty.filter(f => String(f.facultyProfileId) === String(nextSubject.facultyId)).map(f => String(f._id))) : new Set());
      const eligible = options.faculty.filter(f => allowedIds.has(String(f._id)));
      if (nextIsLab) {
        defaultFaculties = eligible.map(f => f._id);
        defaultFaculty = defaultFaculties[0] || '';
      } else {
        defaultFaculty = eligible[0]?._id || '';
        defaultFaculties = defaultFaculty ? [defaultFaculty] : [];
      }
    }
    setShowAllFaculty(false);
    setForm(current => ({
      ...current,
      subject: subjectId,
      faculty: defaultFaculty,
      faculties: defaultFaculties,
      batch: '',
    }));
  };
  const handleBuildingChange = building => setForm(current => ({ ...current, building, roomNo: '' }));

  const uploadHodSignature = async (event, scope, file, isFirstYear = false) => {
    event.preventDefault();
    if (!scope || !file) {
      toast.error(isFirstYear ? 'Select the first-year HOD signature image.' : 'Select a department and signature image.');
      return;
    }
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      toast.error('Only PNG and JPG/JPEG images are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Signature image must be 5 MB or smaller.');
      return;
    }

    setHodUploading(true);
    try {
      const formData = new FormData();
      formData.append('signature', file);
      const target = isFirstYear ? 'first-year' : scope;
      await api.put(`/admin/hod-signatures/${encodeURIComponent(target)}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const { data } = await api.get('/admin/hod-signatures');
      setHodDepartments(data.data.departments || []);
      setFirstYearHodSignature(data.data.firstYearSignature || null);
      if (isFirstYear) setFirstYearHodFile(null);
      else setHodFile(null);
      toast.success(isFirstYear ? 'First-year HOD signature updated' : 'Department HOD signature updated');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to upload HOD signature');
    } finally {
      setHodUploading(false);
    }
  };

  const deleteHodSignature = async (scope, isFirstYear = false) => {
    if (!window.confirm(isFirstYear ? 'Remove the common first-year HOD signature?' : 'Remove the HOD signature for this department?')) return;
    try {
      const target = isFirstYear ? 'first-year' : scope;
      await api.delete(`/admin/hod-signatures/${encodeURIComponent(target)}`);
      const { data } = await api.get('/admin/hod-signatures');
      setHodDepartments(data.data.departments || []);
      setFirstYearHodSignature(data.data.firstYearSignature || null);
      toast.success(isFirstYear ? 'First-year HOD signature removed' : 'Department HOD signature removed');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to remove HOD signature');
    }
  };

  const persistBatches = async nextBatches => {
    if (!section?._id) return;
    const { data } = await api.patch(`/sections/${section._id}/batches`, { batches: nextBatches });
    setSection(data.data.section);
    setSectionBatches(data.data.section.batches || []);
  };

  const addBatch = async () => {
    const batch = batchDraft.trim();
    if (!batch || sectionBatches.includes(batch)) return;
    try {
      await persistBatches([...sectionBatches, batch]);
      setBatchDraft('');
    } catch {
      toast.error('Batch save failed');
    }
  };

  const removeBatch = async batch => {
    try {
      await persistBatches(sectionBatches.filter(value => value !== batch));
      setForm(current => ({ ...current, batch: current.batch === batch ? '' : current.batch }));
    } catch {
      toast.error('Batch update failed');
    }
  };

  const handleSave = async event => {
    event.preventDefault();
    setConflicts([]);
    const days = editingEntry ? [editingEntry.day] : form.days;
    if (!selectedRoom?._id) {
      setConflicts(['Please select a valid building and room number.']);
      return;
    }
    if (isLab && (!form.faculties || form.faculties.length === 0)) {
      setConflicts(['Please select at least one faculty member for the lab.']);
      return;
    }
    if (!isLab && !form.faculty) {
      setConflicts(['Please select a faculty member.']);
      return;
    }
    const payloadEntries = days.map(day => ({
      section: section._id,
      subject: form.subject,
      faculty: isLab ? (form.faculties[0] || form.faculty) : form.faculty,
      faculties: isLab ? form.faculties : [form.faculty],
      subjectType: selectedSubject?.subjectType || 'Subject',
      showAllFaculty,
      room: selectedRoom._id,
      batch: isLab ? (form.batch || null) : null,
      day,
      startSlot: Number(form.daySlots[day]),
      academicYear,
      semester: Number(semester),
    }));

    setSaving(true);
    try {
      if (editingEntry) await api.put(`/timetable/${editingEntry._id}`, payloadEntries[0]);
      else await api.post('/timetable', { entries: payloadEntries });
      toast.success(editingEntry ? 'Timetable entry updated' : 'Timetable entries saved');
      setShowModal(false);
      await loadEntries();
    } catch (error) {
      if (error.response?.status === 409) {
        const serverErrors = error.response.data.errors || [{ message: error.response.data.message }];
        setConflicts(serverErrors.map(item => item.day ? `Day ${item.day}: ${item.message}` : item.message));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingEntry || !window.confirm('Delete this timetable entry?')) return;
    setSaving(true);
    try {
      await api.delete(`/timetable/${editingEntry._id}`);
      toast.success('Timetable entry deleted');
      setShowModal(false);
      await loadEntries();
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20"><div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-600 border-t-transparent" /></div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-primary-700"><Calendar className="h-5 w-5" /><span className="text-sm font-semibold">Academic planning</span></div>
          <h1 className="mt-1 text-2xl font-bold text-slate-800">Timetable</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {filtersReady && (
            <button
              type="button"
              onClick={() => downloadAdminTimetablePdf({ academicYear, section: section._id, semester, term }).catch(error => toast.error(error.message || 'Failed to download timetable PDF'))}
              className="btn-secondary"
            >
              <Download className="h-4 w-4" />Download PDF
            </button>
          )}
          {filtersReady && <button type="button" onClick={() => openCreate()} disabled={!settingsLoaded} className="btn-primary"><Plus className="h-4 w-4" />{TIMETABLE_MESSAGES.ADD_CLASS}</button>}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-primary-100 bg-primary-50/50 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">Period time slots</h2>
          <p className="mt-0.5 text-xs text-slate-600">Set times by department and year. Slots are optional each day, so weekdays can have different class counts.</p>
        </div>
        <button type="button" onClick={() => openPeriodSettings(null)} className="btn-secondary whitespace-nowrap">
          <Settings2 className="h-4 w-4" />Set period timings
        </button>
      </div>

      {settingsError && department && year && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{settingsError}</p>}

      <details className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 hover:bg-slate-50">
          <span>
            <span className="block text-sm font-semibold text-slate-700">HOD signature settings</span>
            <span className="mt-0.5 block text-xs text-slate-500">Optional signatures for timetable PDFs</span>
          </span>
          {hodDepartmentsError && <span title={hodDepartmentsError} className="text-xs font-medium text-red-600">Signature API unavailable</span>}
        </summary>
        <div className="border-t border-slate-100 p-4">
          <p className="mb-4 text-xs text-slate-500">First-year PDFs use one common HOD signature; other years use their department HOD signature.</p>
        <div className="mb-5 rounded-xl border border-primary-100 bg-primary-50/40 p-4">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Common First-Year HOD</h3>
              <p className="mt-1 text-xs text-slate-500">This signature appears on first-year timetable PDFs for every department.</p>
            </div>
            {firstYearHodSignature && (
              <div className="flex items-center gap-2">
                <img
                  src={`${signaturePreviewUrl(firstYearHodSignature.imageUrl)}${firstYearHodSignature.imageUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(firstYearHodSignature.updatedAt || '')}`}
                  alt="Common first-year HOD signature"
                  className="h-10 w-20 object-contain"
                />
                <button type="button" onClick={() => deleteHodSignature('first-year', true)} className="rounded-lg p-2 text-red-500 hover:bg-red-50" title="Remove first-year HOD signature">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
          <form onSubmit={event => uploadHodSignature(event, 'first-year', firstYearHodFile, true)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="label flex-1">
              First-year HOD signature image
              <input className="input mt-1" type="file" accept="image/png,image/jpeg" onChange={event => setFirstYearHodFile(event.target.files?.[0] || null)} />
            </label>
            <button type="submit" disabled={hodUploading || !firstYearHodFile} className="btn-primary whitespace-nowrap">
              {hodUploading ? 'Uploading...' : firstYearHodSignature ? 'Replace signature' : 'Upload signature'}
            </button>
          </form>
        </div>
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-800">Department HODs</h3>
          <p className="mt-1 text-xs text-slate-500">Used for department timetable PDFs in years 2–4.</p>
        </div>
        <form onSubmit={event => uploadHodSignature(event, hodDepartment, hodFile)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="label sm:w-64">
            Department
            <select className="input mt-1" value={hodDepartment} onChange={event => setHodDepartment(event.target.value)}>
              <option value="">
                {hodDepartmentsLoading ? 'Loading departments...' : hodDepartments.length ? 'Select department' : 'No departments found'}
              </option>
              {hodDepartments.map(item => (
                <option key={item.department} value={item.department}>{item.departmentLabel}</option>
              ))}
            </select>
            {hodDepartmentsError && <p className="mt-1 text-xs text-red-600">{hodDepartmentsError}</p>}
          </label>
          <label className="label flex-1">
            Signature image
            <input
              className="input mt-1"
              type="file"
              accept="image/png,image/jpeg"
              onChange={event => setHodFile(event.target.files?.[0] || null)}
            />
          </label>
          <button type="submit" disabled={hodUploading || !hodDepartment || !hodFile} className="btn-primary whitespace-nowrap">
            {hodUploading ? 'Uploading...' : 'Upload / Replace'}
          </button>
        </form>
        {hodDepartments.some(item => item.signature) && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {hodDepartments.filter(item => item.signature).map(item => (
              <div key={item.department} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                <img
                  src={`${signaturePreviewUrl(item.signature.imageUrl)}${item.signature.imageUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(item.signature.updatedAt || '')}`}
                  alt={`${item.departmentLabel} HOD signature`}
                  className="h-12 w-24 object-contain"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-700">{item.departmentLabel}</p>
                  <p className="truncate text-xs text-slate-400">{item.signature.fileName}</p>
                </div>
                <button type="button" onClick={() => deleteHodSignature(item.department)} className="rounded-lg p-2 text-red-500 hover:bg-red-50" title="Remove signature">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
        </div>
      </details>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-6">
          <h2 className="text-sm font-semibold text-slate-800">Choose filters to view or edit a timetable</h2>
          <p className="mt-1 text-xs text-slate-500">Select the session, department, year, term, semester, and section. You can leave any day's slots empty; click a free slot to add a class or a scheduled class to edit it.</p>
        </div>
        <label className="label">Session<select className="input mt-1" value={academicYear} onChange={event => resetFromAcademicYear(event.target.value)}><option value="">Select session</option>{academicYears.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className="label">Department<select className="input mt-1" value={department} disabled={!academicYear} onChange={event => resetFromDepartment(event.target.value)}><option value="">Select department</option>{departmentOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="label">Year<select className="input mt-1" value={year} disabled={!department} onChange={event => resetFromYear(event.target.value)}><option value="">Select year</option>{years.map(value => <option key={value} value={value}>{value === 1 ? '1st Year' : value === 2 ? '2nd Year' : value === 3 ? '3rd Year' : '4th Year'}</option>)}</select></label>
        <label className="label">Term<select className="input mt-1" value={term} disabled={!year} onChange={event => resetFromTerm(event.target.value)}><option value="july-december">July-December</option><option value="january-june">January-June</option></select></label>
          <label className="label">Semester<select className="input mt-1" value={semester} disabled={!year} onChange={event => resetFromSemester(event.target.value)}><option value="">Select semester</option>{semesters.map(value => <option key={value} value={value}>Semester {value}</option>)}</select></label>
          <label className="label">Section<select className="input mt-1" value={sectionName} disabled={!semester} onChange={event => resolveSelectedSection(event.target.value)}><option value="">Select section</option>{sections.map(value => <option key={value} value={value}>Section {value}</option>)}</select></label>
        <div className="flex items-end text-sm text-slate-500">{entries.length} scheduled {entries.length === 1 ? 'entry' : 'entries'}</div>
      </div>

      {filtersReady ? (
        <>
          <p className="text-xs text-slate-500">Click a period time on the left to edit its timing. Click an empty cell to add a class, or a class card to edit it.</p>
          <TimetableGrid
            entries={entries}
            mode="admin"
            timetableSettings={timetableSettings}
            onEmptyCell={settingsLoaded ? openCreate : undefined}
            onEntryClick={openEdit}
            onTimeSlotClick={openPeriodSettings}
          />
        </>
      ) : <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center text-sm text-slate-500">{TIMETABLE_MESSAGES.SELECT_ALL_FILTERS}</div>}

      {showSettingsDialog && (
        <TimetableSettingsDialog
          departmentOptions={departmentOptions}
          initialDepartment={department}
          initialYear={year}
          focusPeriod={settingsFocusPeriod}
          onClose={() => {
            setShowSettingsDialog(false);
            setSettingsFocusPeriod(null);
          }}
          onSaved={settings => {
            if (settings.department === department && Number(settings.year) === Number(year)) {
              setTimetableSettings(settings);
              setSettingsLoaded(true);
              setSettingsError('');
            }
          }}
        />
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSave} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-start justify-between"><div><h2 className="text-xl font-bold text-slate-800">{editingEntry ? TIMETABLE_MESSAGES.EDIT_TIMETABLE_ENTRY : TIMETABLE_MESSAGES.ADD_TIMETABLE_CLASS}</h2><p className="mt-1 text-sm text-slate-500">{getDepartmentLabel(selectedSection?.department)} · {selectedSection?.sectionName} · Semester {semester}</p></div><button type="button" onClick={closeModal} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>

            {conflicts.length > 0 && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><p className="font-semibold">Scheduling conflicts detected:</p>{conflicts.map((message, index) => <p key={`${message}-${index}`} className="mt-1">{message}</p>)}</div>}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="label sm:col-span-2">Subject<select required className="input mt-1" value={form.subject} onChange={event => handleSubjectChange(event.target.value)}><option value="">Select subject</option>{filteredSubjects.map(subject => <option key={`${subject.subjectType}-${subject._id}`} value={subject._id}>{subject.type === 'lab' ? '[LAB] ' : ''}{subject.code} · {subject.name} {subject.type === 'lab' ? '' : '(THEORY)'}</option>)}</select>{!filteredSubjects.length && <p className="mt-1 text-xs text-amber-700">{TIMETABLE_MESSAGES.NO_SUBJECTS_AVAILABLE}</p>}</label>
              {isLab ? (
                <div className="label">
                  <div className="flex items-center justify-between">
                    <span>Faculty (Multiple for Lab)</span>
                    <span className="text-xs font-normal text-slate-500">{form.faculties.length} selected</span>
                  </div>
                  <div className="mt-1 max-h-36 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 space-y-1">
                    {facultyChoices.length === 0 ? (
                      <p className="text-xs text-amber-700 py-1">{TIMETABLE_MESSAGES.NO_FACULTY_ASSIGNED}</p>
                    ) : (
                      facultyChoices.map(faculty => {
                        const checked = form.faculties.includes(faculty._id);
                        return (
                          <label key={faculty._id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={e => {
                                const next = e.target.checked
                                  ? [...form.faculties, faculty._id]
                                  : form.faculties.filter(id => id !== faculty._id);
                                setForm(current => ({
                                  ...current,
                                  faculties: next,
                                  faculty: next[0] || '',
                                }));
                              }}
                              className="rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                            />
                            <span className="text-slate-700 text-xs font-medium">{faculty.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                  {form.subject && !assignedFaculty.length && (
                    <>
                      <p className="mt-1 text-xs text-amber-700">{TIMETABLE_MESSAGES.NO_FACULTY_ASSIGNED}</p>
                      <label className="mt-2 flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={showAllFaculty}
                          onChange={event => {
                            setShowAllFaculty(event.target.checked);
                            setForm(current => ({ ...current, faculty: '', faculties: [] }));
                          }}
                        />
                        Show all faculty
                      </label>
                    </>
                  )}
                  {form.subject && form.faculties.length === 0 && (
                    <p className="mt-1 text-xs text-red-500">Please select at least one faculty member.</p>
                  )}
                </div>
              ) : (
                <label className="label">
                  Faculty
                  <select
                    required
                    disabled={!form.subject}
                    className="input mt-1"
                    value={form.faculty}
                    onChange={event => setForm(current => ({ ...current, faculty: event.target.value, faculties: [event.target.value] }))}
                  >
                    <option value="">Select faculty</option>
                    {facultyChoices.map(faculty => (
                      <option key={faculty._id} value={faculty._id}>{faculty.name}</option>
                    ))}
                  </select>
                  {form.subject && !assignedFaculty.length && (
                    <>
                      <p className="mt-1 text-xs text-amber-700">{TIMETABLE_MESSAGES.NO_FACULTY_ASSIGNED}</p>
                      <label className="mt-2 flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={showAllFaculty}
                          onChange={event => {
                            setShowAllFaculty(event.target.checked);
                            setForm(current => ({ ...current, faculty: '', faculties: [] }));
                          }}
                        />
                        Show all faculty
                      </label>
                    </>
                  )}
                </label>
              )}
              <label className="label">Building<select required className="input mt-1" value={form.building} onChange={event => handleBuildingChange(event.target.value)}><option value="">Select building</option>{roomConfig.BUILDINGS.filter(building => roomOptions.some(room => room.building === building)).map(building => <option key={building} value={building}>{building}</option>)}</select></label>
              <label className="label">Room No.<select required className="input mt-1" value={form.roomNo} disabled={!form.building} onChange={event => setForm(current => ({ ...current, roomNo: event.target.value }))}><option value="">Select room no.</option>{roomNumbers.filter(roomNo => roomOptions.some(room => room.building === form.building && room.roomNo === roomNo)).map(roomNo => <option key={roomNo} value={roomNo}>{form.building}-{roomNo}</option>)}</select></label>
              <div className="label">Batch<select className="input mt-1" value={isLab ? form.batch : ''} disabled={!isLab} required={isLab} onChange={event => setForm(current => ({ ...current, batch: event.target.value }))}><option value="">{isLab ? 'Select batch' : 'All students'}</option>{isLab && sectionBatches.map(batch => <option key={batch} value={batch}>{batch}</option>)}</select>{isLab && <div className="mt-2 flex gap-2"><input className="input" value={batchDraft} onChange={event => setBatchDraft(event.target.value)} placeholder="Add batch" /><button type="button" onClick={addBatch} className="btn-secondary whitespace-nowrap">Add</button></div>}{isLab && <div className="mt-2 flex flex-wrap gap-1">{sectionBatches.map(batch => <button type="button" key={batch} onClick={() => removeBatch(batch)} className="badge-blue" title={`Remove ${batch}`}>{batch} ×</button>)}</div>}</div>
              <div className="label">Duration<div className="input mt-1 bg-slate-100">{isLab ? TIMETABLE_MESSAGES.DURATION_LAB : TIMETABLE_MESSAGES.DURATION_THEORY}</div></div>
            </div>

            {!editingEntry && <fieldset className="mt-5 rounded-xl border border-slate-200 p-4"><legend className="px-1 text-sm font-semibold text-slate-700">Repeat on days</legend><div className="grid gap-2 sm:grid-cols-5">{DAYS.map(day => <label key={day.value} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={form.days.includes(day.value)} onChange={() => toggleDay(day.value)} />{day.label.slice(0, 3)}</label>)}</div></fieldset>}

            <div className="mt-4 space-y-3">{(editingEntry ? [editingEntry.day] : form.days).map(day => <label key={day} className="label flex items-center justify-between gap-4"><span>{DAYS.find(item => item.value === Number(day))?.label} time</span><select className="input max-w-xs" value={form.daySlots[day] || 1} onChange={event => setDaySlot(day, event.target.value)}>{(isLab ? getLabStartSlots(timetableSettings) : timetableSettings.validSlotNumbers).map(value => <option key={value} value={value}>{isLab ? `${formatTime(timetableSettings.slots[String(value)].start)} - ${formatTime(timetableSettings.slots[String(value + 1)].end)}` : timetableSettings.slots[String(value)].label}</option>)}</select></label>)}</div>

            <div className="mt-6 flex flex-wrap justify-end gap-3"><button type="button" onClick={closeModal} className="btn-secondary">Cancel</button>{editingEntry && <button type="button" onClick={handleDelete} disabled={saving} className="btn-danger"><Trash2 className="h-4 w-4" />Delete</button>}<button type="submit" disabled={saving || !form.subject} className="btn-primary">{saving ? 'Saving...' : <><Pencil className="h-4 w-4" />Save</>}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
