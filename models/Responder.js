const mongoose = require("mongoose");

const responderSchema = new mongoose.Schema(
  {
    // ✅ Unique system-generated ID e.g. RES-4827
    responderId: { type: String, unique: true, sparse: true },

    name:        { type: String, required: true },
    email:       { type: String },
    type:        { type: String, enum: ["Ambulance", "Doctor", "Paramedic"], required: true },
    phone:       { type: String },

    // ✅ Password for responder login
    password:    { type: String },

    isAvailable: { type: Boolean, default: true },

    // ✅ GeoJSON location for $nearSphere queries
    location: {
      type:        { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], default: [0, 0] }, // [longitude, latitude]
    },
  },
  { timestamps: true }
);

// ✅ Required for MongoDB geospatial queries
responderSchema.index({ location: "2dsphere" });

module.exports = mongoose.model("Responder", responderSchema);