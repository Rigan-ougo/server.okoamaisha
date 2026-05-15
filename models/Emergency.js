const mongoose = require("mongoose");

const emergencySchema = new mongoose.Schema({
  type:        { type: String, required: true },
  description: { type: String, required: true },
  username:    { type: String, required: true },
  email:       { type: String, required: true },
  latitude:    { type: Number },
  longitude:   { type: Number },
  status:      { type: String, default: "pending" },

  assignedResponder: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Responder",
    default: null,
  },

  // ✅ Response time tracking
  assignedAt:  { type: Date, default: null }, // when responder was assigned
  respondedAt: { type: Date, default: null }, // when responder clicked "On My Way"
  resolvedAt:  { type: Date, default: null }, // when emergency was marked resolved

  rating:          { type: Number },
  feedbackMessage: { type: String },

}, { timestamps: true });

module.exports = mongoose.model("Emergency", emergencySchema);