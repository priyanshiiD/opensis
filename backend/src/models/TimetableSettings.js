const mongoose = require('mongoose');

const timetableSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'default' },
  department: { type: String, trim: true },
  year: { type: Number, min: 1, max: 4 },
  slots: { type: mongoose.Schema.Types.Mixed, required: true },
  lunch: { type: mongoose.Schema.Types.Mixed, required: true },
}, { timestamps: true });

module.exports = mongoose.model('TimetableSettings', timetableSettingsSchema);
