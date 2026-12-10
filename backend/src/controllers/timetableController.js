const mongoose = require('mongoose');
const TimetableEntry = require('../models/TimetableEntry');
const Section = require('../models/Section');
const Subject = require('../models/Subject');
const Lab = require('../models/Lab');
const Room = require('../models/Room');
const User = require('../models/User');
const Faculty = require('../models/Faculty');
const FacultyTeachingAssignment = require('../models/FacultyTeachingAssignment');
const { validateEntry, duplicateKeyMessage } = require('../services/timetableValidator');
const { getStudentTimetable, getFacultyTimetable, getTodayTimetable } = require('../services/timetableData');
const { createTimetablePdf, cleanFilenamePart } = require('../utils/timetablePdf');
const { departmentValues } = require('../utils/departments');
const {
  getTimetableSettings,
  getTimetableSettingsByScope,
  validateTimetableSettings,
  saveTimetableSettings,
} = require('../services/timetableSettings');

const populateEntry = query => query
  .populate('section', 'department year sectionName batches')
  .populate('subject', 'code name type subjectType branch semester facultyId')
  .populate('room', 'name building roomNo type')
  .populate('faculty', 'email role')
  .populate('faculties', 'email role');

const addFacultyNames = async entries => {
  const list = Array.isArray(entries) ? entries : [entries];
  const subjectIds = list.map(entry => entry.subject?._id || entry.subject).filter(Boolean);
  const [subjectDocs, labDocs] = await Promise.all([
    Subject.find({ _id: { $in: subjectIds } }).select('code name type').lean(),
    Lab.find({ _id: { $in: subjectIds } }).select('code name').lean(),
  ]);
  const subjectMap = new Map(subjectDocs.map(subject => [subject._id.toString(), subject]));
  labDocs.forEach(lab => subjectMap.set(lab._id.toString(), { ...lab, type: 'lab' }));

  const facultyIds = list.flatMap(entry => {
    const ids = [];
    if (Array.isArray(entry.faculties) && entry.faculties.length > 0) {
      entry.faculties.forEach(f => ids.push((f?._id || f)?.toString()));
    }
    if (entry.faculty) {
      ids.push((entry.faculty?._id || entry.faculty)?.toString());
    }
    return ids;
  }).filter(Boolean);

  const profiles = await Faculty.find({ userId: { $in: facultyIds } }).select('userId firstName lastName').lean();
  const names = new Map(profiles.map(profile => [profile.userId.toString(), `${profile.firstName} ${profile.lastName}`.trim()]));

  return list.map(entry => {
    const entryFacultyIds = (Array.isArray(entry.faculties) && entry.faculties.length > 0)
      ? entry.faculties.map(f => (f?._id || f)?.toString()).filter(Boolean)
      : [(entry.faculty?._id || entry.faculty)?.toString()].filter(Boolean);
    const facultyNames = [...new Set(entryFacultyIds.map(id => names.get(id) || '').filter(Boolean))];
    const facultyName = facultyNames.join(', ') || names.get((entry.faculty?._id || entry.faculty)?.toString()) || entry.faculty?.email || '';

    return {
      ...entry,
      subject: entry.subject
        ? { ...(subjectMap.get((entry.subject?._id || entry.subject)?.toString()) || entry.subject), type: entry.subjectType === 'Lab' ? 'lab' : (entry.subject.type || subjectMap.get((entry.subject?._id || entry.subject)?.toString())?.type) }
        : entry.subject,
      facultyNames,
      facultyName,
    };
  });
};

const normalizeEntries = body => {
  if (Array.isArray(body.entries)) return body.entries;
  return [{ ...body, entries: undefined }];
};

const getSettingsForEntry = async entry => {
  const sectionValue = entry.section;
  const populatedSection = sectionValue && typeof sectionValue === 'object' && sectionValue.department
    ? sectionValue
    : null;
  if (!populatedSection && !mongoose.isValidObjectId(sectionValue?._id || sectionValue)) {
    return getTimetableSettings();
  }
  const section = populatedSection || await Section.findById(sectionValue?._id || sectionValue)
    .select('department year').lean();
  return section
    ? getTimetableSettings(section.department, section.year)
    : getTimetableSettings();
};

const getSettingsByEntryScope = async entries => Promise.all(
  entries.map(entry => getSettingsForEntry(entry))
);

const withCalculatedSlots = (entry, validation) => {
  const faculties = Array.isArray(entry.faculties) && entry.faculties.length > 0
    ? entry.faculties
    : (entry.faculty ? [entry.faculty] : []);
  return {
    ...entry,
    faculty: entry.faculty || faculties[0],
    faculties,
    slotCount: validation.slotCount,
    slots: validation.slots,
  };
};

const conflictResponse = (res, validationResults) => {
  const errors = validationResults.flatMap(({ day, errors }) => errors.map(message => ({ day, message })));
  const badRequestErrors = validationResults.flatMap(result => result.badRequestErrors || []);
  if (badRequestErrors.length) {
    return res.status(400).json({ success: false, message: badRequestErrors.join(' '), errors: badRequestErrors.map(message => ({ message })) });
  }
  return res.status(409).json({
    success: false,
    message: errors.map(error => `Day ${error.day}: ${error.message}`).join(' '),
    errors,
  });
};

exports.getOptions = async (req, res) => {
  try {
    const [subjects, labs, rooms, faculty, assignments] = await Promise.all([
      Subject.find().sort({ code: 1 }).select('code name type branch semester session facultyId').lean(),
      Lab.find().sort({ code: 1 }).select('code name branch semester session facultyId').lean(),
      Room.find().sort({ name: 1 }).lean(),
      User.find({ role: 'faculty', isActive: true }).select('email role').sort({ email: 1 }).lean(),
      FacultyTeachingAssignment.find().select('facultyId itemType subjectId labId session semester branch').lean(),
    ]);
    const profiles = await Faculty.find({ userId: { $in: faculty.map(item => item._id) } })
      .select('userId firstName lastName').lean();
    const names = new Map(profiles.map(profile => [profile.userId.toString(), `${profile.firstName} ${profile.lastName}`.trim()]));
    const profileToUserId = new Map(profiles.map(profile => [profile._id.toString(), profile.userId.toString()]));

    const subjectsWithAssignments = subjects.map(subject => {
      const assignedIds = new Set();
      assignments
        .filter(a => (a.itemType === 'class' || !a.itemType) && a.subjectId && a.subjectId.toString() === subject._id.toString())
        .forEach(a => {
          const userId = profileToUserId.get(a.facultyId?.toString());
          if (userId) assignedIds.add(userId);
        });
      if (subject.facultyId) {
        const userId = profileToUserId.get(subject.facultyId.toString());
        if (userId) assignedIds.add(userId);
      }
      return {
        ...subject,
        subjectType: 'Subject',
        assignedFacultyUserIds: Array.from(assignedIds),
      };
    });

    const labSubjects = labs.map(lab => {
      const assignedIds = new Set();
      assignments
        .filter(a => a.itemType === 'lab' && a.labId && a.labId.toString() === lab._id.toString())
        .forEach(a => {
          const userId = profileToUserId.get(a.facultyId?.toString());
          if (userId) assignedIds.add(userId);
        });
      if (lab.facultyId) {
        const userId = profileToUserId.get(lab.facultyId.toString());
        if (userId) assignedIds.add(userId);
      }
      return {
        ...lab,
        type: 'lab',
        subjectType: 'Lab',
        assignedFacultyUserIds: Array.from(assignedIds),
      };
    });

    res.json({ success: true, data: {
      subjects: [...subjectsWithAssignments, ...labSubjects].sort((a, b) => a.code.localeCompare(b.code)),
      rooms,
      faculty: faculty.map(item => ({
        ...item,
        facultyProfileId: profiles.find(profile => profile.userId.toString() === item._id.toString())?._id || null,
        name: names.get(item._id.toString()) || item.email,
      })),
    } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getSettings = async (req, res) => {
  try {
    const settings = await getTimetableSettings(req.query.department, req.query.year);
    return res.json({ success: true, data: { settings } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateSettings = async (req, res) => {
  try {
    const result = validateTimetableSettings(req.body);
    if (!result.valid) {
      return res.status(400).json({
        success: false,
        message: 'Please correct the timetable period times.',
        errors: result.errors,
      });
    }
    const sections = await Section.find({
      department: { $in: departmentValues(result.settings.department) },
      year: result.settings.year,
    }).select('_id').lean();
    const sectionIds = sections.map(section => section._id);
    if (sectionIds.length) {
      const entries = await TimetableEntry.find({ section: { $in: sectionIds } })
        .select('startSlot slotCount subjectType').lean();
      const periodCount = result.settings.validSlotNumbers.length;
      const invalidEntry = entries.find(entry =>
        Number(entry.startSlot) + Number(entry.slotCount || 1) - 1 > periodCount
      );
      if (invalidEntry) {
        return res.status(409).json({
          success: false,
          message: `Cannot reduce the period count: an existing timetable entry uses period ${invalidEntry.startSlot + Number(invalidEntry.slotCount || 1) - 1}. Move or remove that entry first.`,
        });
      }
      const toMinutes = value => {
        const [hours, minutes] = String(value || '').split(':').map(Number);
        return hours * 60 + minutes;
      };
      const lunchStart = toMinutes(result.settings.lunch.start);
      const lunchEnd = toMinutes(result.settings.lunch.end);
      const invalidLab = entries.find(entry => {
        if (entry.subjectType !== 'Lab') return false;
        const firstPeriod = result.settings.slots[String(entry.startSlot)];
        const lastPeriod = result.settings.slots[String(Number(entry.startSlot) + Number(entry.slotCount || 1) - 1)];
        return firstPeriod && lastPeriod
          && lunchStart < toMinutes(lastPeriod.end)
          && lunchEnd > toMinutes(firstPeriod.start);
      });
      if (invalidLab) {
        return res.status(409).json({
          success: false,
          message: `Cannot move lunch to this time: an existing lab in period ${invalidLab.startSlot} would overlap it. Move that lab first.`,
        });
      }
    }
    await saveTimetableSettings(result.settings);
    return res.json({ success: true, data: { settings: result.settings } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getAdminSections = async (req, res) => {
  try {
    const sections = await Section.find().sort({ department: 1, year: 1, sectionName: 1 })
      .select('_id department year sectionName batches').lean();
    res.json({ success: true, data: { sections } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getFacultyEntriesForAdmin = async (req, res) => {
  try {
    let profile = null;
    if (mongoose.isValidObjectId(req.params.facultyId)) {
      profile = await Faculty.findById(req.params.facultyId).select('userId firstName lastName department').lean();
      if (!profile) {
        profile = await Faculty.findOne({ userId: req.params.facultyId }).select('userId firstName lastName department').lean();
      }
    } else {
      profile = await Faculty.findOne({ userId: req.params.facultyId }).select('userId firstName lastName department').lean();
    }
    if (!profile?.userId) return res.status(404).json({ success: false, message: 'Faculty profile not found' });

    const timetable = await getFacultyTimetable(profile.userId, {
      session: req.academicSession,
      term: req.academicTerm,
      academicYear: req.query.academicYear,
      semester: req.query.semester,
    });
    res.json({
      success: true,
      data: {
        profile,
        ...timetable,
        timetableSettingsByScope: await getTimetableSettingsByScope(timetable.entries),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getToday = async (req, res) => {
  try {
    const data = await getTodayTimetable(req.user._id, req.user.role, new Date(), {
      session: req.academicSession,
      term: req.academicTerm,
      semester: req.academicSemester,
    });
    if (!data) return res.status(404).json({ success: false, message: 'Student profile not found' });
    const timetableSettings = req.user.role === 'faculty'
      ? null
      : await getTimetableSettings(data.studentSection?.department, data.studentSection?.year);
    const timetableSettingsByScope = req.user.role === 'faculty'
      ? await getTimetableSettingsByScope([
        ...(data.entries || []),
        ...(data.nextClass ? [data.nextClass] : []),
      ])
      : undefined;
    return res.json({
      success: true,
      data: {
        ...data,
        ...(timetableSettings ? { timetableSettings } : {}),
        ...(timetableSettingsByScope ? { timetableSettingsByScope } : {}),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getSectionEntries = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.sectionId)) {
      return res.status(400).json({ success: false, message: 'Invalid section id' });
    }
    const filter = { section: req.params.sectionId };
    if (req.query.academicYear) filter.academicYear = String(req.query.academicYear).trim();
    if (req.query.semester) filter.semester = Number(req.query.semester);
    const entries = await populateEntry(TimetableEntry.find(filter).sort({ day: 1, startSlot: 1 })).lean();
    res.json({ success: true, data: { entries: await addFacultyNames(entries) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.validateEntriesPreview = async (req, res) => {
  try {
    const entries = normalizeEntries(req.body);
    if (!entries.length) {
      return res.status(400).json({ success: false, message: 'At least one timetable entry is required', errors: [] });
    }

    const settingsByEntry = await getSettingsByEntryScope(entries);
    const results = await Promise.all(entries.map(async (entry, index) => ({
      day: entry.day,
      ...(await validateEntry(entry, entry.excludeId || null, settingsByEntry[index])),
    })));
    const errors = results.flatMap(result =>
      result.errors.map(message => ({ day: result.day, message }))
    );

    return res.json({
      success: errors.length === 0,
      data: {
        valid: errors.length === 0,
        errors,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message, errors: [{ message: error.message }] });
  }
};

exports.createEntries = async (req, res) => {
  try {
    const entries = normalizeEntries(req.body);
    if (!entries.length) return res.status(400).json({ success: false, message: 'At least one timetable entry is required' });

    const settingsByEntry = await getSettingsByEntryScope(entries);
    const results = await Promise.all(entries.map(async (entry, index) => ({
      day: entry.day,
      ...(await validateEntry(entry, null, settingsByEntry[index])),
    })));
    if (results.some(result => result.errors.length)) return conflictResponse(res, results);

    const created = await TimetableEntry.insertMany(entries.map((entry, index) => withCalculatedSlots(entry, results[index])), { ordered: true });
    const populated = await populateEntry(TimetableEntry.find({ _id: { $in: created.map(entry => entry._id) } }).sort({ day: 1, startSlot: 1 })).lean();
    return res.status(201).json({ success: true, data: { entries: await addFacultyNames(populated) } });
  } catch (error) {
    const message = duplicateKeyMessage(error);
    if (message) return res.status(409).json({ success: false, message, errors: [{ message }] });
    if (error.name === 'ValidationError') return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateEntry = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid timetable entry id' });
    const existing = await TimetableEntry.findById(req.params.id).lean();
    if (!existing) return res.status(404).json({ success: false, message: 'Timetable entry not found' });
    const data = { ...existing, ...req.body, _id: undefined };
    const timetableSettings = await getSettingsForEntry(data);
    const validation = await validateEntry(data, req.params.id, timetableSettings);
    if (!validation.valid) return conflictResponse(res, [{ day: data.day, ...validation }]);

    const updatePayload = withCalculatedSlots({ ...existing, ...req.body }, validation);
    delete updatePayload._id;
    delete updatePayload.createdAt;
    delete updatePayload.updatedAt;
    delete updatePayload.__v;
    const updated = await TimetableEntry.findByIdAndUpdate(req.params.id, updatePayload, { new: true, runValidators: true });
    const populated = await populateEntry(TimetableEntry.findById(updated._id)).lean();
    return res.json({ success: true, data: { entry: (await addFacultyNames([populated]))[0] } });
  } catch (error) {
    const message = duplicateKeyMessage(error);
    if (message) return res.status(409).json({ success: false, message, errors: [{ message }] });
    if (error.name === 'ValidationError') return res.status(400).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteEntry = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid timetable entry id' });
    const deleted = await TimetableEntry.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Timetable entry not found' });
    return res.json({ success: true, message: 'Timetable entry deleted' });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getMyFacultyEntries = async (req, res) => {
  try {
    const timetable = await getFacultyTimetable(req.user._id, {
      session: req.academicSession,
      term: req.academicTerm,
      academicYear: req.query.academicYear,
      semester: req.query.semester,
    });
    res.json({
      success: true,
      data: {
        ...timetable,
        timetableSettingsByScope: await getTimetableSettingsByScope(timetable.entries),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.diagnoseFacultyIds = async (req, res) => {
  try {
    const entries = await TimetableEntry.find()
      .select('_id faculty academicYear semester section subject')
      .populate('section', 'department year sectionName')
      .populate('subject', 'code name')
      .lean();
    const facultyIds = [...new Set(entries.map(entry => entry.faculty?.toString()).filter(Boolean))];
    const [users, profiles] = await Promise.all([
      User.find({ _id: { $in: facultyIds } }).select('_id email role isActive').lean(),
      Faculty.find({ userId: { $in: facultyIds } }).select('userId firstName lastName employeeId').lean(),
    ]);
    const usersById = new Map(users.map(user => [user._id.toString(), user]));
    const profilesByUserId = new Map(profiles.map(profile => [profile.userId.toString(), profile]));
    const report = entries.map(entry => {
      const facultyId = entry.faculty?.toString();
      const user = usersById.get(facultyId);
      const profile = profilesByUserId.get(facultyId);
      return {
        entryId: entry._id,
        facultyId,
        academicYear: entry.academicYear,
        semester: entry.semester,
        section: entry.section,
        subject: entry.subject,
        facultyUser: user || null,
        facultyProfile: profile || null,
        status: user?.role === 'faculty' && user.isActive && profile ? 'valid' : 'orphan-or-mismatched',
      };
    });
    return res.json({
      success: true,
      data: {
        total: report.length,
        valid: report.filter(item => item.status === 'valid').length,
        invalid: report.filter(item => item.status !== 'valid').length,
        entries: report,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.downloadMyPdf = async (req, res) => {
  try {
    const role = req.user.role;
    const filters = {
      session: req.academicSession,
      term: req.academicTerm,
      semester: req.academicSemester ?? req.query.semester,
      academicYear: req.query.academicYear,
    };
    const data = role === 'student'
      ? await getStudentTimetable(req.user._id, filters)
      : await getFacultyTimetable(req.user._id, filters);
    if (!data) return res.status(404).json({ success: false, message: `${role} profile not found` });

    const entries = data.entries || [];
    const academicYear = data.selectedAcademicYear;
    const headerName = role === 'student'
      ? `${data.student.firstName} ${data.student.lastName}`.trim()
      : data.facultyName;
    const filename = `Timetable_${cleanFilenamePart(headerName)}_${cleanFilenamePart(academicYear)}.pdf`;

    const department = role === 'student'
      ? (data.studentSection?.department || data.student?.section?.department || data.student?.branch || null)
      : (data.facultyDepartment || null);

    const timetableSettings = role === 'student'
      ? await getTimetableSettings(data.studentSection?.department, data.studentSection?.year)
      : undefined;
    const timetableSettingsByScope = role === 'faculty'
      ? await getTimetableSettingsByScope(entries)
      : undefined;
    await createTimetablePdf(res, {
      entries,
      role,
      headerName,
      section: role === 'student'
        ? { ...data.studentSection, ...(typeof data.student?.section === 'object' ? data.student.section : {}) }
        : data.student?.section,
      studentBatch: data.student?.batch,
      academicYear,
      department,
      filename,
      ...(timetableSettings ? { timetableSettings } : {}),
      ...(timetableSettingsByScope ? { timetableSettingsByScope } : {}),
    });
    return;
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.downloadAdminPdf = async (req, res) => {
  try {
    const { section: sectionId, academicYear, semester, term } = req.query;
    const selectedSemester = Number(semester);
    if (
      !mongoose.isValidObjectId(sectionId)
      || !String(academicYear || '').trim()
      || !Number.isInteger(selectedSemester)
      || selectedSemester < 1
      || selectedSemester > 8
      || !['july-december', 'january-june'].includes(term)
    ) {
      return res.status(400).json({ success: false, message: 'Valid section, academic year, semester and term filters are required' });
    }

    const section = await Section.findById(sectionId).select('department year sectionName').lean();
    if (!section) return res.status(404).json({ success: false, message: 'Section not found' });

    const entries = await populateEntry(TimetableEntry.find({
      section: sectionId,
      academicYear: String(academicYear).trim(),
      semester: selectedSemester,
    }).sort({ day: 1, startSlot: 1 })).lean();
    const department = section.department;
    const filename = `Timetable_${cleanFilenamePart(section.department)}_${cleanFilenamePart(section.sectionName)}_${cleanFilenamePart(academicYear)}_Sem${selectedSemester}.pdf`;

    const timetableSettings = await getTimetableSettings(section.department, section.year);
    await createTimetablePdf(res, {
      entries: await addFacultyNames(entries),
      role: 'admin',
      section,
      academicYear: String(academicYear).trim(),
      semester: selectedSemester,
      term,
      department,
      filename,
      timetableSettings,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getFilteredEntries = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.query.section)) {
      return res.status(400).json({ success: false, message: 'A valid section filter is required' });
    }
    const filter = { section: req.query.section };
    if (req.query.academicYear) filter.academicYear = String(req.query.academicYear).trim();
    if (req.query.semester) filter.semester = Number(req.query.semester);
    const entries = await populateEntry(TimetableEntry.find(filter)).sort({ day: 1, startSlot: 1 }).lean();
    res.json({ success: true, data: { entries: await addFacultyNames(entries) } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};