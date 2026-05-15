const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    username: { type: String, required: true },
    email:    { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role:     { type: String, enum: ["user", "admin", "responder"], default: "user" },

    // ✅ Link a responder account to a user login (optional)
    responderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Responder",
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", UserSchema);