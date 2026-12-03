const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  aliases: [{ type: String, trim: true }],
  isActive: { type: Boolean, default: true },
}, { timestamps: true, autoIndex: false });

module.exports = mongoose.model('Department', departmentSchema);