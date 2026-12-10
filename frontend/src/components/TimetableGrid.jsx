import React from 'react';
import { Pencil } from 'lucide-react';
import defaultTimetableSettings from '../constants/timetableSlots';
import { TIMETABLE_MESSAGES } from '../constants/timetableMessages';
import { getTimetableSettingsForEntry } from '../utils/timetableSchedule';

const DAYS = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
];

const entryStart = entry => Number(entry.startSlot || entry.slots?.[0]);
const entryEnd = entry => entryStart(entry) + Number(entry.slotCount || entry.slots?.length || 1) - 1;
const toMinutes = value => {
  const [hours, minutes] = String(value || '').split(':').map(Number);
  return hours * 60 + minutes;
};
const sectionLabel = section => {
  if (!section) return 'Section unavailable';
  return `${section.department || ''} ${section.year ? `${section.year}${section.year === 1 ? 'st' : section.year === 2 ? 'nd' : section.year === 3 ? 'rd' : 'th'} Yr` : ''} - ${section.sectionName || ''}`.trim();
};
const roomLabel = room => room?.displayName || room?.name || (room?.building && room?.roomNo ? `${room.building}-${room.roomNo}` : 'Room unavailable');
const subjectLabel = subject => {
  const code = subject?.code || '';
  const name = subject?.name || '';
  return [code, name].filter(Boolean).join(' · ') || 'Subject unavailable';
};

const entryTimeLabel = (entry, settings) => {
  const start = Number(entry.startSlot || entry.slots?.[0]);
  const end = start + Number(entry.slotCount || entry.slots?.length || 1) - 1;
  const startSlot = settings.slots[String(start)];
  const endSlot = settings.slots[String(end)];
  if (!startSlot || !endSlot) return '';
  return `${startSlot.label.split(' - ')[0]} - ${endSlot.label.split(' - ').pop()}`;
};

function EntryCard({ entry, mode, studentBatch, onClick, timeLabel }) {
  const faculty = entry.facultyName || entry.faculty?.email || 'Faculty unavailable';
  const room = roomLabel(entry.room);
  const subject = subjectLabel(entry.subject);
  const batch = entry.batch || (mode === 'faculty' ? '' : 'All students');
  return (
    <button type="button" onClick={onClick} title={mode === 'admin' ? 'Click to edit this timetable entry' : undefined} className={`min-w-0 flex-1 h-full overflow-hidden rounded-lg border px-2 py-2 text-left ${mode === 'student' && entry.batch && studentBatch && entry.batch !== studentBatch ? 'border-slate-200 bg-slate-50 opacity-60' : 'border-primary-100 bg-primary-50'} hover:border-primary-300 hover:bg-primary-100`}>
      {mode === 'admin' && <span className="float-right ml-1 text-primary-500"><Pencil className="h-3 w-3" /></span>}
      <span className="block truncate text-xs font-bold text-primary-800">{entry.subject?.type === 'lab' && <span className="mr-1 rounded bg-amber-100 px-1 text-[9px] text-amber-800">LAB</span>}{subject}</span>
      {timeLabel && <span className="block truncate text-[10px] font-medium text-primary-700">{timeLabel}</span>}
      <span className="block truncate text-[11px] text-slate-600">{mode === 'faculty' ? sectionLabel(entry.section) : faculty}</span>
      {mode === 'faculty' && entry.facultyNames && entry.facultyNames.length > 1 && (
        <span className="block truncate text-[10px] text-slate-500" title={entry.facultyName}>Co-faculty: {entry.facultyName}</span>
      )}
      {batch && <span className="block text-[11px] font-medium text-slate-600">{batch}{mode === 'student' && entry.batch && entry.batch === studentBatch && <span className="ml-1 rounded bg-emerald-100 px-1 text-[9px] text-emerald-700">Your batch</span>}</span>}
      <span className="block break-words text-[11px] leading-tight text-slate-500">{room}</span>
    </button>
  );
}

export default function TimetableGrid({
  entries = [],
  mode = 'student',
  studentBatch,
  onEmptyCell,
  onEntryClick,
  onTimeSlotClick,
  timetableSettings = defaultTimetableSettings,
  timetableSettingsByScope = {},
}) {
  const hasScopedSettings = Object.keys(timetableSettingsByScope).length > 0;
  const showExactPeriodTimes = mode !== 'faculty' && !hasScopedSettings;
  const periodCount = hasScopedSettings
    ? Math.max(...Object.values(timetableSettingsByScope).map(settings => settings.validSlotNumbers.length))
    : timetableSettings.validSlotNumbers.length;
  const rows = showExactPeriodTimes
    ? [
      ...timetableSettings.validSlotNumbers.map(key => ({
        key,
        label: timetableSettings.slots[String(key)].label,
        start: toMinutes(timetableSettings.slots[String(key)].start),
      })),
      { key: 'lunch', label: timetableSettings.lunch.label, start: toMinutes(timetableSettings.lunch.start) },
    ].sort((left, right) => left.start - right.start)
    : Array.from({ length: periodCount }, (_, index) => ({
      key: index + 1,
      label: `Period ${index + 1}`,
    }));
  const byDay = DAYS.reduce((result, day) => {
    result[day.value] = entries.filter(entry => Number(entry.day) === day.value);
    return result;
  }, {});

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <table className="min-w-[980px] w-full border-collapse text-sm">
        <thead>
          <tr className="bg-slate-800 text-white">
            <th className="w-40 px-4 py-3 text-left font-semibold">Time</th>
            {DAYS.map(day => <th key={day.value} className="px-3 py-3 text-left font-semibold">{day.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            if (row.key === 'lunch') {
              return (
                <tr key={row.key} className="bg-slate-100 text-slate-500">
                  <th className="border-t border-slate-200 px-4 py-4 text-left text-xs font-semibold">{row.label}</th>
                  <td colSpan={5} className="border-t border-slate-200 px-4 py-4 text-center text-xs font-semibold uppercase tracking-wider">Lunch · No classes</td>
                </tr>
              );
            }

            return (
              <tr key={row.key} className="h-[100px] align-top">
                <th className="h-[100px] border-t border-slate-200 bg-slate-50 px-2 py-2 text-left text-xs font-medium text-slate-600">
                  {mode === 'admin' && onTimeSlotClick ? (
                    <button
                      type="button"
                      onClick={() => onTimeSlotClick(row.key)}
                      title={`Click to edit Period ${row.key} timing`}
                      className="group flex h-full w-full flex-col items-start justify-center rounded-md px-2 text-left hover:bg-primary-50 hover:text-primary-700"
                    >
                      <span>{row.label}</span>
                      <span className="mt-1 flex items-center gap-1 text-[10px] font-medium text-primary-600 opacity-80 group-hover:opacity-100">
                        <Pencil className="h-3 w-3" />Edit time
                      </span>
                    </button>
                  ) : row.label}
                </th>
                {DAYS.map(day => {
                  const dayEntries = byDay[day.value];
                  const startsHere = dayEntries.filter(entry => entryStart(entry) === row.key);
                  const coveredByPrevious = dayEntries.some(entry => entryStart(entry) < row.key && entryEnd(entry) >= row.key);
                  if (coveredByPrevious) return null;

                  const rowSpan = Math.max(1, ...startsHere.map(entry => Number(entry.slotCount || entry.slots?.length || 1)));
                  return (
                    <td key={day.value} rowSpan={rowSpan} className="relative h-[100px] border-l border-t border-slate-200 p-1">
                      {startsHere.length ? (
                        <div className="absolute inset-1 flex gap-1">
                          {startsHere.map(entry => {
                            const settings = getTimetableSettingsForEntry(entry, timetableSettingsByScope, timetableSettings);
                            return <EntryCard key={entry._id} entry={entry} mode={mode} studentBatch={studentBatch} timeLabel={hasScopedSettings ? entryTimeLabel(entry, settings) : ''} onClick={() => onEntryClick?.(entry)} />;
                          })}
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={mode !== 'admin'}
                          onClick={() => onEmptyCell?.(day.value, row.key)}
                          className={`absolute inset-1 rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 ${mode === 'admin' ? 'hover:border-primary-300 hover:bg-primary-50 hover:text-primary-600' : 'cursor-default'}`}
                        >
                          {mode === 'admin' ? TIMETABLE_MESSAGES.ADD_CLASS : 'Free'}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
