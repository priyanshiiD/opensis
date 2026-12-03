require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const path = require('path');
const connectDB = require('./src/config/db');

const authRoutes = require('./src/routes/auth');
const adminRoutes = require('./src/routes/admin');
const studentRoutes = require('./src/routes/student');
const facultyRoutes = require('./src/routes/faculty');
const timetableRoutes = require('./src/routes/timetable');
const sectionRoutes = require('./src/routes/sections');
const complaintRoutes = require('./src/routes/complaints');
const departmentRoutes = require('./src/routes/departments');
const { syncRooms } = require('./src/services/roomSync');
const { initializeDepartmentDirectory } = require('./src/utils/departments');
const TimetableEntry = require('./src/models/TimetableEntry');
const FileAsset = require('./src/models/FileAsset');
const { migrateAcademicScheme } = require('./src/migrations/academicScheme');
const { migrateSgsitsEmails } = require('./scripts/migrate-sgsits-emails');

const app = express();

// Auto-seed: check if admin exists, if not seed the database
const autoSeed = async () => {
  const User = require('./src/models/User');
  const count = await User.countDocuments();
  if (count === 0) {
    console.log('⚡ No users found — auto-seeding database...');
    // Run seed inline
    const bcrypt = require('bcryptjs');
    const Admin = require('./src/models/Admin');
    const Student = require('./src/models/Student');
    const Faculty = require('./src/models/Faculty');
    const Subject = require('./src/models/Subject');
    const Lab = require('./src/models/Lab');
    const FacultyTeachingAssignment = require('./src/models/FacultyTeachingAssignment');
    const Notice = require('./src/models/Notice');
    const LibraryBook = require('./src/models/LibraryBook');
    const Assignment = require('./src/models/Assignment');
    const Fee = require('./src/models/Fee');
    const Attendance = require('./src/models/Attendance');
    const Section = require('./src/models/Section');

    const hash = (p) => bcrypt.hash(p, 12);

    const adminUser = await User.create({ email: 'admin@sgsits.ac.in', passwordHash: await hash('Admin@123'), role: 'admin' });
    const admin = await Admin.create({ userId: adminUser._id, firstName: 'Super', lastName: 'Admin', phone: '9000000000' });

    const f1User = await User.create({ email: 'prof.sharma@sgsits.ac.in', passwordHash: await hash('Faculty@123'), role: 'faculty' });
    const f2User = await User.create({ email: 'prof.gupta@sgsits.ac.in', passwordHash: await hash('Faculty@123'), role: 'faculty' });

    const faculty1 = await Faculty.create({ userId: f1User._id, employeeId: 'EMP001', firstName: 'Rajesh', lastName: 'Sharma', department: 'IT', designation: 'Associate Professor', qualification: 'M.Tech', joiningDate: new Date('2018-07-01'), phone: '9111111111' });
    const faculty2 = await Faculty.create({ userId: f2User._id, employeeId: 'EMP002', firstName: 'Priya', lastName: 'Gupta', department: 'CSE', designation: 'Assistant Professor', qualification: 'Ph.D', joiningDate: new Date('2020-01-15'), phone: '9222222222' });

    const SESSION = '2024-2025';
    const sub1 = await Subject.create({ code: 'IT30501', name: 'Data Structures & Algorithms', type: 'theory', branch: 'IT', semester: 5, session: SESSION, l: 3, t: 1, p: 0, credits: 4, facultyId: faculty1._id });
    const sub2 = await Subject.create({ code: 'IT30502', name: 'Computer Networks', type: 'theory', branch: 'IT', semester: 5, session: SESSION, l: 3, t: 0, p: 0, credits: 3, facultyId: faculty1._id });
    const sub3 = await Subject.create({ code: 'CS30501', name: 'Database Management Systems', type: 'theory', branch: 'CSE', semester: 5, session: SESSION, l: 3, t: 1, p: 0, credits: 4, facultyId: faculty2._id });
    const sub4 = await Subject.create({ code: 'CS30502', name: 'Operating Systems', type: 'theory', branch: 'CSE', semester: 5, session: SESSION, l: 3, t: 1, p: 0, credits: 3, facultyId: faculty2._id });
    const lab1 = await Lab.create({ code: 'IT30501', name: 'Data Structures Lab', branch: 'IT', semester: 5, year: 3, session: SESSION, l: 0, t: 0, p: 2, credits: 1, facultyId: faculty1._id });

    const defaultSection = await Section.findOneAndUpdate(
      { department: 'IT', year: 3, sectionName: 'A' },
      { $set: { batches: ['A1', 'A2', 'A3'] } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    await Faculty.findByIdAndUpdate(faculty1._id, { subjectsTaught: [sub1._id, sub2._id] });
    await Faculty.findByIdAndUpdate(faculty2._id, { subjectsTaught: [sub3._id, sub4._id] });

    await FacultyTeachingAssignment.insertMany([
      { facultyId: faculty1._id, itemType: 'class', subjectId: sub1._id, session: SESSION, term: 'july-december', semester: 5, branch: 'IT' },
      { facultyId: faculty1._id, itemType: 'class', subjectId: sub2._id, session: SESSION, term: 'july-december', semester: 5, branch: 'IT' },
      { facultyId: faculty1._id, itemType: 'lab', labId: lab1._id, session: SESSION, term: 'july-december', semester: 5, branch: 'IT' },
      { facultyId: faculty2._id, itemType: 'class', subjectId: sub3._id, session: SESSION, term: 'july-december', semester: 5, branch: 'CSE' },
      { facultyId: faculty2._id, itemType: 'class', subjectId: sub4._id, session: SESSION, term: 'july-december', semester: 5, branch: 'CSE' },
    ]);

    const makeStudent = async (email, enrollNo, first, last) => {
      const u = await User.create({ email, passwordHash: await hash('Student@123'), role: 'student' });
      return Student.create({ userId: u._id, enrollmentNo: enrollNo, firstName: first, lastName: last, branch: 'IT', currentSemester: 5, section: defaultSection._id, year: 3, session: '2024-25', gender: 'female', phone: '9000000001', fatherName: 'Ram ' + last, motherName: 'Sita ' + last });
    };

    const s1 = await makeStudent('alice@sgsits.ac.in', '0801IT221001', 'Alice', 'Patel');
    const s2 = await makeStudent('bob@sgsits.ac.in', '0801IT221002', 'Bob', 'Verma');
    const s3 = await makeStudent('carol@sgsits.ac.in', '0801IT221003', 'Carol', 'Singh');

    for (const student of [s1, s2, s3]) {
      await Fee.create({ studentId: student._id, session: '2024-25', semester: 5, amount: 45000, dueDate: new Date('2024-08-31') });
    }

    await Notice.create({ title: 'Semester Exam Schedule Released', body: 'End semester exams for Semester 5 start from November 15. Please check the exam schedule section.', audience: 'all', postedBy: admin._id, isPinned: true });
    await Notice.create({ title: 'Assignment Submission Deadline', body: 'All pending assignments must be submitted by October 30, 2024. Late submissions will not be accepted.', audience: 'students', postedBy: admin._id });

    await LibraryBook.insertMany([
      { bookId: 'LB001', title: 'Introduction to Algorithms', author: 'Cormen et al.', isbn: '978-0262033848', copiesTotal: 5, copiesAvailable: 3 },
      { bookId: 'LB002', title: 'Computer Networks', author: 'Andrew Tanenbaum', isbn: '978-0132126953', copiesTotal: 4, copiesAvailable: 2 },
      { bookId: 'LB003', title: 'Database System Concepts', author: 'Silberschatz et al.', isbn: '978-0073523323', copiesTotal: 3, copiesAvailable: 3 },
      { bookId: 'LB004', title: 'Operating System Concepts', author: 'Silberschatz et al.', isbn: '978-1118063330', copiesTotal: 4, copiesAvailable: 4 },
      { bookId: 'LB005', title: 'Clean Code', author: 'Robert C. Martin', isbn: '978-0132350884', copiesTotal: 2, copiesAvailable: 1 },
    ]);

    await Assignment.create({ title: 'Implement BFS and DFS', description: 'Implement Breadth First Search and Depth First Search algorithms and compare their time complexities.', subjectId: sub1._id, facultyId: faculty1._id, dueDate: new Date('2024-10-30'), maxMarks: 20 });

    await Attendance.create({ subjectId: sub1._id, facultyId: faculty1._id, date: new Date('2024-10-01'), semester: 5, branch: 'IT', section: 'A', records: [
      { studentId: s1._id, status: 'present' },
      { studentId: s2._id, status: 'present' },
      { studentId: s3._id, status: 'absent' },
    ]});

    console.log('✅ Auto-seed complete! Demo users ready.');
  } else {
    console.log(`✅ Database has ${count} users — skipping seed.`);
  }
};

const corsOptions = {
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Academic-Session', 'x-academic-term'],
  credentials: true
};
app.use(cors(corsOptions));

app.use(express.json({ limit: '5mb' }));
const wantsDownload = (req) => req.query.download === '1' || req.query.download === 'true';

const sendStoredAsset = (res, asset, downloadName, cacheControl = 'public, max-age=86400') => {
  res.set('Content-Type', asset.contentType || 'application/octet-stream');
  res.set('Cache-Control', cacheControl);
  if (downloadName) {
    const safe = String(downloadName).replace(/["\r\n\\]/g, '_');
    res.set('Content-Disposition', `attachment; filename="${safe}"`);
  }
  return res.send(asset.data);
};

app.get('/uploads/*', async (req, res, next) => {
  try {
    const key = decodeURIComponent(req.params[0] || '').replace(/\\/g, '/');
    if (!key || key.includes('..')) return next();
    const asset = await FileAsset.findOne({ key });
    if (!asset) return next();
    // Uploaded paths are not versioned, so revalidate in case a file was replaced.
    return sendStoredAsset(res, asset, wantsDownload(req) ? asset.fileName || path.basename(key) : null, 'public, max-age=0, must-revalidate');
  } catch (err) {
    return next();
  }
});

app.use('/uploads', express.static(path.join(__dirname, 'src/uploads')));
// Serve project docs (sample CSV/XLSX) at /docs
app.use('/docs', express.static(path.join(__dirname, '..', 'docs')));

// Serve dynamically generated XLSX samples for frontend downloads
const { createStudentWorkbook, createFacultyWorkbook, createStudentTemplateWorkbook, createFacultyTemplateWorkbook } = require('./src/utils/excelExport');

app.get('/docs/sample_students.xlsx', async (req, res) => {
  try {
    // Simple sample rows matching the current bulk upload format
    const samples = [
      { rollNo: 'STU001', fullName: 'Rahul Sharma', email: 'rahul.sharma@sgsits.ac.in', branch: 'IT', semester: 1 },
      { rollNo: 'STU002', fullName: 'Priya Verma', email: 'priya.verma@sgsits.ac.in', branch: 'CSE', semester: 3 },
    ];

    const workbook = createStudentTemplateWorkbook(samples);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sample_students.xlsx"');
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Error generating student sample XLSX', err);
    res.status(500).send('Failed to generate sample');
  }
});

app.get('/docs/sample_faculty.xlsx', async (req, res) => {
  try {
    const samples = [
      { employeeId: 'FAC001', namePrefix: 'Dr.', fullName: 'Amit Mishra', email: 'amit.mishra@sgsits.ac.in', department: 'IT', designation: 'Professor' },
      { employeeId: 'FAC002', namePrefix: 'Ms.', fullName: 'Neha Bhat', email: 'neha.bhat@sgsits.ac.in', department: 'CSE', designation: 'Assistant Professor' },
    ];

    const workbook = createFacultyTemplateWorkbook(samples);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sample_faculty.xlsx"');
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Error generating faculty sample XLSX', err);
    res.status(500).send('Failed to generate sample');
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/faculty', facultyRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/sections', sectionRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/departments', departmentRoutes);

// Serve stored assets (public: used directly by <img> tags and file links).
app.get('/api/files/:id', async (req, res) => {
  try {
    // Do not use .lean() here: it returns the Buffer field as a BSON Binary,
    // which must not be JSON-serialized. The hydrated document has a real Buffer.
    const asset = await FileAsset.findById(req.params.id);
    if (!asset) return res.status(404).end();
    return sendStoredAsset(res, asset, wantsDownload(req) ? asset.fileName || 'download' : null);
  } catch (err) {
    return res.status(404).end();
  }
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  if (err.isImportUploadError) {
    return res.status(400).json({ success: false, message: err.message });
  }
  if (err.message && err.message.includes('Invalid file format')) {
    return res.status(400).json({ success: false, message: err.message });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      message: 'The request is too large. Reduce the number of rows or the amount of syllabus text.',
    });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    const isImport = String(req.path || '').includes('/subjects/import');
    return res.status(400).json({
      success: false,
      message: isImport ? 'File size limit exceeded. Maximum size is 5MB.' : 'File size limit exceeded. Maximum size is 10MB.',
    });
  }
  res.status(500).json({ success: false, message: 'Internal server error' });
});

const PORT = process.env.PORT || 5000;
connectDB().then(async () => {
  await initializeDepartmentDirectory();
  await syncRooms();
  await TimetableEntry.syncIndexes();
  await migrateSgsitsEmails();
  await migrateAcademicScheme();
  await autoSeed();
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}).catch(err => {
  console.error('Startup synchronization error:', err);
  process.exit(1);
});
