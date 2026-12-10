import React, { useEffect, useRef, useState } from 'react';
import { Clock, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api/axios';
import academicConfig from '../../../shared/academicConfig.json';
import defaultTimetableSettings from '../constants/timetableSlots';

const cloneSettings = settings => JSON.parse(JSON.stringify(settings));
const toMinutes = value => {
  const [hours, minutes] = String(value || '').split(':').map(Number);
  return hours * 60 + minutes;
};
const toTime = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
const yearLabel = year => `${year}${year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th'} Year`;
const MAX_PERIODS = defaultTimetableSettings.maxPeriods;

export default function TimetableSettingsDialog({ departmentOptions, initialDepartment, initialYear, focusPeriod, onClose, onSaved }) {
  const [department, setDepartment] = useState(initialDepartment || '');
  const [year, setYear] = useState(initialYear ? String(initialYear) : '');
  const [settings, setSettings] = useState(() => cloneSettings(defaultTimetableSettings));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const firstPeriodInput = useRef(null);

  useEffect(() => {
    if (!department || !year) {
      setSettings(cloneSettings(defaultTimetableSettings));
      setError('');
      setLoadError('');
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError('');
    setLoadError('');
    api.get('/timetable/settings', { params: { department, year } })
      .then(({ data }) => {
        if (active) {
          setSettings(data.data.settings);
          setLoadError('');
        }
      })
      .catch(requestError => {
        if (!active) return;
        const message = requestError.response?.status === 404
          ? 'The configured backend does not have the timetable settings API yet. Restart or redeploy the backend, then refresh.'
          : requestError.response?.data?.message || 'Failed to load period timings';
        setError(message);
        setLoadError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [department, year]);

  useEffect(() => {
    if (!loading && focusPeriod && department && year) {
      firstPeriodInput.current?.focus();
      firstPeriodInput.current?.scrollIntoView({ block: 'center' });
    }
  }, [loading, focusPeriod, department, year]);

  const updatePeriod = (number, field, value) => {
    setSettings(current => ({
      ...current,
      slots: {
        ...current.slots,
        [number]: { ...current.slots[String(number)], [field]: value },
      },
    }));
    setError('');
  };

  const updateDuration = (number, value) => {
    const duration = Number(value);
    if (!Number.isInteger(duration) || duration < 1) return;
    const start = toMinutes(settings.slots[String(number)].start);
    if (start + duration > 1439) return;
    updatePeriod(number, 'end', toTime(start + duration));
  };

  const updatePeriodCount = value => {
    const nextCount = Number(value);
    if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > MAX_PERIODS) return;
    const currentCount = settings.validSlotNumbers.length;
    const slots = { ...settings.slots };
    for (let number = currentCount + 1; number <= nextCount; number += 1) {
      const previous = slots[String(number - 1)];
      const duration = Math.max(1, toMinutes(previous.end) - toMinutes(previous.start));
      const start = toMinutes(previous.end);
      if (start + duration > 1439) {
        setError('There is not enough time left in the day to add another period. Adjust the existing periods first.');
        return;
      }
      slots[String(number)] = { start: toTime(start), end: toTime(start + duration) };
    }
    Object.keys(slots).forEach(number => {
      if (Number(number) > nextCount) delete slots[number];
    });
    setSettings(current => ({
      ...current,
      slots,
      validSlotNumbers: Array.from({ length: nextCount }, (_, index) => index + 1),
    }));
    setError('');
  };

  const updateLunch = (field, value) => {
    setSettings(current => ({ ...current, lunch: { ...current.lunch, [field]: value } }));
    setError('');
  };

  const save = async event => {
    event.preventDefault();
    if (loadError) return;
    if (!department || !year) {
      setError('Select a department and class year first.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/timetable/settings', {
        ...settings,
        periodCount: settings.validSlotNumbers.length,
        department,
        year: Number(year),
      });
      onSaved(data.data.settings);
      toast.success(`Timings saved for ${department} · ${yearLabel(Number(year))}`);
      onClose();
    } catch (requestError) {
      const errors = requestError.response?.data?.errors || [];
      const message = errors.length
        ? errors.join(' ')
        : requestError.response?.data?.message || 'Failed to save period timings';
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="timetable-settings-title">
      <form onSubmit={save} className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-slate-100 bg-white px-6 py-5">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-primary-50 p-2 text-primary-700"><Clock className="h-5 w-5" /></span>
            <div>
              <h2 id="timetable-settings-title" className="text-xl font-bold text-slate-800">Period timings</h2>
              <p className="mt-1 text-sm text-slate-500">Set the available time slots for a department and year. These are not required every day—leave unused slots empty. Labs use two consecutive slots.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Close period settings">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
            <label className="label">
              Department
              <select className="input mt-1" value={department} onChange={event => setDepartment(event.target.value)} required>
                <option value="">Select department</option>
                {departmentOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className="label">
              Class year
              <select className="input mt-1" value={year} onChange={event => setYear(event.target.value)} required>
                <option value="">Select year</option>
                {academicConfig.YEARS.map(value => <option key={value} value={value}>{yearLabel(value)}</option>)}
              </select>
            </label>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading timings for this department and year…</div>
          ) : loadError ? (
            <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{loadError}</p>
          ) : department && year ? (
            <>
              <label className="label block max-w-xs">
                Available time slots
                <select
                  aria-label="Available time slots"
                  className="input mt-1"
                  value={settings.validSlotNumbers.length}
                  onChange={event => updatePeriodCount(event.target.value)}
                >
                  {Array.from({ length: MAX_PERIODS }, (_, index) => index + 1).map(count => (
                    <option key={count} value={count}>{count} {count === 1 ? 'period' : 'periods'}</option>
                  ))}
                </select>
              </label>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[620px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr><th className="px-4 py-3">Period</th><th className="px-4 py-3">Starts</th><th className="px-4 py-3">Ends</th><th className="px-4 py-3">Duration</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {settings.validSlotNumbers.map(number => {
                      const period = settings.slots[String(number)];
                      const duration = toMinutes(period.end) - toMinutes(period.start);
                      return (
                        <tr key={number}>
                          <th className="whitespace-nowrap px-4 py-3 text-left font-semibold text-slate-700">Period {number}</th>
                          <td className="px-4 py-2"><input ref={number === focusPeriod ? firstPeriodInput : null} aria-label={`Period ${number} starts`} required type="time" className="input" value={period.start} onChange={event => updatePeriod(number, 'start', event.target.value)} /></td>
                          <td className="px-4 py-2"><input aria-label={`Period ${number} ends`} required type="time" className="input" value={period.end} onChange={event => updatePeriod(number, 'end', event.target.value)} /></td>
                          <td className="px-4 py-2"><div className="flex items-center gap-2"><input aria-label={`Period ${number} duration in minutes`} required type="number" min="1" max={1439 - toMinutes(period.start)} className="input w-24" value={duration > 0 ? duration : ''} onChange={event => updateDuration(number, event.target.value)} /><span className="text-xs text-slate-500">min</span></div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col gap-3 rounded-xl border border-amber-100 bg-amber-50/60 p-4 sm:flex-row sm:items-end">
                <div className="mr-auto"><p className="font-semibold text-slate-700">Lunch break</p><p className="mt-1 text-xs text-slate-500">Set the break time independently from the period count.</p></div>
                <label className="label">Starts<input required type="time" className="input mt-1" value={settings.lunch.start} onChange={event => updateLunch('start', event.target.value)} /></label>
                <label className="label">Ends<input required type="time" className="input mt-1" value={settings.lunch.end} onChange={event => updateLunch('end', event.target.value)} /></label>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 px-5 py-10 text-center text-sm text-slate-500">Choose a department and year to view or edit that timetable.</div>
          )}

          {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={loading || saving || Boolean(loadError) || !department || !year} className="btn-primary">
            {saving ? 'Saving…' : 'Save timings'}
          </button>
        </div>
      </form>
    </div>
  );
}
