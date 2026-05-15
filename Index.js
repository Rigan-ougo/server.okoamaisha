const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const User = require("./models/User");
const Emergency = require("./models/Emergency");
const Responder = require("./models/Responder");

const app = express();

app.use(cors());
app.use(express.json());

mongoose
  .connect("mongodb://127.0.0.1:27017/emergencydb")
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => console.error("❌ MongoDB connection error:", err));

// ─────────────────────────────────────────────────────────────────────────── //
//  ROOT
// ─────────────────────────────────────────────────────────────────────────── //

app.get("/", (req, res) => {
  res.send("Okoa Maisha backend on the move 🚀🚀");
});

// ─────────────────────────────────────────────────────────────────────────── //
//  SMART ASSIGNMENT HELPERS
// ─────────────────────────────────────────────────────────────────────────── //

const getResponderPriority = (emergencyType) => {
  switch (emergencyType) {
    case "Accident":
      return ["Ambulance", "Paramedic", "Doctor"];
    case "Heart Attack":
      return ["Ambulance", "Doctor", "Paramedic"];
    case "Poisoning":
      return ["Doctor", "Paramedic", "Ambulance"];
    case "Childbirth":
      return ["Doctor", "Paramedic", "Ambulance"];
    default:
      return ["Ambulance", "Paramedic", "Doctor"];
  }
};

const findBestResponder = async (emergencyType, latitude, longitude) => {
  const priorityList = getResponderPriority(emergencyType);

  for (const responderType of priorityList) {
    const responder = await Responder.findOne({
      isAvailable: true,
      type: responderType,
      location: {
        $nearSphere: {
          $geometry: {
            type: "Point",
            coordinates: [parseFloat(longitude), parseFloat(latitude)],
          },
          $maxDistance: 50000,
        },
      },
    });

    if (responder) {
      console.log(`✅ Matched: ${responder.name} (${responder.type}) for ${emergencyType}`);
      return {
        responder,
        matchedType: responderType,
        ideal: responderType === priorityList[0],
      };
    }
  }

  console.log(`⚠️ No responder found for ${emergencyType}`);
  return { responder: null, matchedType: null, ideal: false };
};

// ─────────────────────────────────────────────────────────────────────────── //
//  GENERATE UNIQUE RESPONDER ID
// ─────────────────────────────────────────────────────────────────────────── //

const generateResponderId = async () => {
  let unique = false;
  let responderId = "";

  while (!unique) {
    const number = Math.floor(1000 + Math.random() * 9000);
    responderId = `RES-${number}`;
    const existing = await Responder.findOne({ responderId });
    if (!existing) unique = true;
  }

  return responderId;
};

// ─────────────────────────────────────────────────────────────────────────── //
//  AUTH — USER
// ─────────────────────────────────────────────────────────────────────────── //

// Register regular user
app.post("/api/register", async (req, res) => {
  try {
    const { username, email, password } = req.body;

    const existingUser = await User.findOne({ email });
    if (existingUser)
      return res.status(400).json({ success: false, error: "User already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = new User({ username, email, password: hashedPassword, role: "user" });
    await user.save();

    res.json({ success: true, message: "User registered successfully" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ✅ One-time admin creation route — run once then it's safe to leave
app.post("/api/create-admin", async (req, res) => {
  try {
    const existing = await User.findOne({ email: "admin@okoamaisha.com" });
    if (existing)
      return res.json({ success: false, message: "Admin already exists" });

    const hashedPassword = await bcrypt.hash("admin123", 10);
    const admin = new User({
      username: "Admin",
      email: "admin@okoamaisha.com",
      password: hashedPassword,
      role: "admin",
    });
    await admin.save();

    res.json({
      success: true,
      message: "✅ Admin created!",
      credentials: {
        email: "admin@okoamaisha.com",
        password: "admin123",
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Login for users and admins (email + password)
app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user)
      return res.status(404).json({ success: false, error: "User not found" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch)
      return res.status(400).json({ success: false, error: "Invalid credentials" });

    const token = jwt.sign(
      { id: user._id, role: user.role },
      "secretkey",
      { expiresIn: "1h" }
    );

    res.json({
      success: true,
      token,
      username: user.username,
      email: user.email,
      role: user.role,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ✅ Login for responders (responderId + password)
app.post("/api/responder-login", async (req, res) => {
  try {
    const { responderId, password } = req.body;

    const responder = await Responder.findOne({ responderId });
    if (!responder)
      return res.status(404).json({ success: false, error: "Responder ID not found" });

    const isMatch = await bcrypt.compare(password, responder.password);
    if (!isMatch)
      return res.status(400).json({ success: false, error: "Invalid password" });

    const token = jwt.sign(
      { id: responder._id, role: "responder" },
      "secretkey",
      { expiresIn: "1h" }
    );

    res.json({
      success: true,
      token,
      username: responder.name,
      responderId: responder._id,
      role: "responder",
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────── //
//  AUTH — RESPONDER (Admin creates responder accounts)
// ─────────────────────────────────────────────────────────────────────────── //

app.post("/api/responders/register", async (req, res) => {
  try {
    const { name, email, type, phone, latitude, longitude, password } = req.body;

    // ✅ Auto-generate unique Responder ID
    const responderId = await generateResponderId();

    // ✅ Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // ✅ Create Responder profile with ID and password
    const responder = new Responder({
      name,
      email,
      type,
      phone,
      responderId,
      password: hashedPassword,
      isAvailable: true,
      location: {
        type: "Point",
        coordinates: [parseFloat(longitude), parseFloat(latitude)],
      },
    });

    await responder.save();

    res.json({
      success: true,
      message: `Responder account created for ${name}`,
      responderId,
      responder,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────── //
//  EMERGENCIES
// ─────────────────────────────────────────────────────────────────────────── //

// Submit emergency + SMART AUTO-ASSIGN
app.post("/api/emergencies", async (req, res) => {
  try {
    const { type, description, username, email, latitude, longitude } = req.body;

    let nearestResponder = null;
    let isIdealMatch = false;

    if (latitude && longitude) {
      const result = await findBestResponder(type, latitude, longitude);
      nearestResponder = result.responder;
      isIdealMatch = result.ideal;
    }

    const emergency = new Emergency({
      type,
      description,
      username,
      email,
      latitude,
      longitude,
      status: nearestResponder ? "in_progress" : "pending",
      assignedResponder: nearestResponder ? nearestResponder._id : null,
      assignedAt: nearestResponder ? new Date() : null,
    });

    await emergency.save();

    if (nearestResponder) {
      nearestResponder.isAvailable = false;
      await nearestResponder.save();
    }

    const populated = await Emergency.findById(emergency._id).populate(
      "assignedResponder",
      "name type phone responderId"
    );

    let message = "";
    if (nearestResponder) {
      message = isIdealMatch
        ? `✅ ${nearestResponder.name} (${nearestResponder.type}) is the ideal responder and is on the way!`
        : `✅ ${nearestResponder.name} (${nearestResponder.type}) has been assigned. No ideal responder was nearby but help is on the way!`;
    } else {
      message = "⚠️ No responders available nearby. Admin has been notified.";
    }

    res.json({
      success: true,
      emergency: populated,
      assignedResponder: nearestResponder
        ? {
            name: nearestResponder.name,
            type: nearestResponder.type,
            phone: nearestResponder.phone,
            isIdealMatch,
          }
        : null,
      message,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get all emergencies (admin view)
app.get("/api/emergencies", async (req, res) => {
  try {
    const emergencies = await Emergency.find()
      .populate("assignedResponder", "name type phone responderId")
      .sort({ createdAt: -1 });
    res.json(emergencies);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get emergencies for a specific user
app.get("/api/emergencies/user/:email", async (req, res) => {
  try {
    const emergencies = await Emergency.find({ email: req.params.email })
      .populate("assignedResponder", "name type phone")
      .sort({ createdAt: -1 });
    res.json(emergencies);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get emergencies assigned to a specific responder
app.get("/api/emergencies/responder/:responderId", async (req, res) => {
  try {
    const emergencies = await Emergency.find({
      assignedResponder: req.params.responderId,
    })
      .populate("assignedResponder", "name type phone responderId")
      .sort({ createdAt: -1 });
    res.json(emergencies);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get stats
app.get("/api/emergencies/stats", async (req, res) => {
  try {
    const { email } = req.query;
    const filter = email ? { email } : {};

    const logged   = await Emergency.countDocuments(filter);
    const awaiting = await Emergency.countDocuments({ ...filter, status: "pending" });
    const handled  = await Emergency.countDocuments({ ...filter, status: "in_progress" });
    const closed   = await Emergency.countDocuments({ ...filter, status: "resolved" });

    res.json({ success: true, logged, awaiting, handled, closed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Update emergency status
app.put("/api/emergencies/:id", async (req, res) => {
  try {
    const { status, assignedResponderId } = req.body;
    const updateData = { status };

    if (assignedResponderId) {
      updateData.assignedResponder = assignedResponderId;
      updateData.assignedAt = new Date();
    }

    // ✅ Track when responder is on the way
    if (status === "in_progress") {
      updateData.respondedAt = new Date();
    }

    // ✅ Track when emergency is resolved + free up responder
    if (status === "resolved") {
      updateData.resolvedAt = new Date();
      const emergency = await Emergency.findById(req.params.id);
      if (emergency && emergency.assignedResponder) {
        await Responder.findByIdAndUpdate(emergency.assignedResponder, {
          isAvailable: true,
        });
      }
    }

    const updated = await Emergency.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    ).populate("assignedResponder", "name type phone responderId");

    if (!updated)
      return res.status(404).json({ success: false, error: "Emergency not found" });

    res.json({ success: true, emergency: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Clear all emergencies
app.delete("/api/emergencies/clear", async (req, res) => {
  try {
    await Emergency.deleteMany({});
    await Responder.updateMany({}, { isAvailable: true });
    res.json({ success: true, message: "All emergencies cleared and responders freed" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────── //
//  FEEDBACK
// ─────────────────────────────────────────────────────────────────────────── //

app.post("/api/feedback", async (req, res) => {
  try {
    const { emergencyId, rating, feedbackMessage } = req.body;

    const emergency = await Emergency.findById(emergencyId);
    if (!emergency)
      return res.status(404).json({ success: false, error: "Emergency not found" });

    emergency.rating = rating;
    emergency.feedbackMessage = feedbackMessage;
    await emergency.save();

    res.json({ success: true, message: "Thanks for your feedback!" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────── //
//  RESPONDERS
// ─────────────────────────────────────────────────────────────────────────── //

// Get all responders
app.get("/api/responders", async (req, res) => {
  try {
    const responders = await Responder.find().sort({ createdAt: -1 });
    res.json(responders);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Add a single responder without login account
app.post("/api/responders", async (req, res) => {
  try {
    const { name, type, phone, latitude, longitude } = req.body;

    const responder = new Responder({
      name,
      type,
      phone,
      isAvailable: true,
      location: {
        type: "Point",
        coordinates: [parseFloat(longitude), parseFloat(latitude)],
      },
    });

    await responder.save();
    res.json({ success: true, responder });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Toggle responder availability
app.put("/api/responders/:id/availability", async (req, res) => {
  try {
    const { isAvailable } = req.body;
    const responder = await Responder.findByIdAndUpdate(
      req.params.id,
      { isAvailable },
      { new: true }
    );
    if (!responder)
      return res.status(404).json({ success: false, error: "Responder not found" });

    res.json({ success: true, responder });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete a responder
app.delete("/api/responders/:id", async (req, res) => {
  try {
    await Responder.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Responder deleted" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ✅ Seed responders WITH login accounts — Machakos/Kangundo area
app.post("/api/responders/seed", async (req, res) => {
  try {
    await Responder.deleteMany({});

    const defaultPassword = await bcrypt.hash("okoa1234", 10);

    const seedData = [
      { name: "Ambulance A1",  type: "Ambulance", phone: "0711000001", coordinates: [37.27500, -1.53100] },
      { name: "Doctor Jane",   type: "Doctor",    phone: "0711000002", coordinates: [37.27300, -1.53300] },
      { name: "Ambulance B2",  type: "Ambulance", phone: "0711000003", coordinates: [37.27600, -1.53400] },
      { name: "Doctor Ahmed",  type: "Doctor",    phone: "0711000004", coordinates: [37.27200, -1.53000] },
      { name: "Paramedic Ken", type: "Paramedic", phone: "0711000005", coordinates: [37.27400, -1.53200] },
    ];

    const responders = [];
    const credentials = [];

    for (const r of seedData) {
      const responderId = await generateResponderId();
      const responder = await Responder.create({
        name: r.name,
        type: r.type,
        phone: r.phone,
        responderId,
        password: defaultPassword,
        isAvailable: true,
        location: { type: "Point", coordinates: r.coordinates },
      });
      responders.push(responder);
      credentials.push({ name: r.name, responderId, password: "okoa1234" });
    }

    res.json({
      success: true,
      message: `${responders.length} responders seeded with login accounts`,
      credentials,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────── //
//  START SERVER
// ─────────────────────────────────────────────────────────────────────────── //

const PORT = 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});