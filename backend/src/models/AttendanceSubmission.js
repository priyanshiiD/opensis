const mongoose = require('mongoose');

const studentAttendanceSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  enrollmentNo: { type: String, trim: true },
  studentName: { type: String, trim: true },
  attendance: [{
    date: { type: String, required: true },
    status: { type: String, enum: ['present', 'absent'], required: true },
  }],
}, { _id: false });

const attendanceSubmissionSchema = new mongoose.Schema({
  scopeKey: { type: String, required: true, unique: true, index: true },
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Faculty', required: true, index: true },
  itemType: { type: String, enum: ['class', 'lab'], required: true },
  itemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  itemCode: { type: String, trim: true },
  itemName: { type: String, trim: true },
  department: { type: String, required: true, trim: true, index: true },
  year: { type: Number, required: true },
  semester: { type: Number, required: true, min: 1, max: 8, index: true },
  session: { type: String, required: true, trim: true, index: true },
  month: { type: String, required: true, match: /^\d{4}-\d{2}$/, index: true },
  batch: { type: String, trim: true, default: '' },
  sessionDates: [{ type: String }],
  students: [studentAttendanceSchema],
  status: {
    type: String,
    enum: ['preparing', 'pending', 'approved', 'rejected'],
    default: 'pending',
    index: true,
  },
  submittedAt: { type: Date, default: Date.now },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  reviewedAt: Date,
  reviewRemark: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });

attendanceSubmissionSchema.index({ session: 1, semester: 1, status: 1, department: 1 });

module.exports = mongoose.model('AttendanceSubmission', attendanceSubmissionSchema);
