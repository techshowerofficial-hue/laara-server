const express = require("express");
const path = require("path");
const cors = require("cors");
const credentialRoutes =
  require("./routes/credentialRoutes");
const employeeRoutes = require("./routes/employeeRoutes");
const characterRoutes =
  require("./routes/characterRoutes");
const executionRoutes =
  require("./routes/executionRoutes");
  const authRoutes = require("./routes/authRoutes");
const connectionRoutes = require("./routes/connectionRoutes.js");
const masterDriveRoutes = require("./routes/masterDriveRoutes");
const paymentRoutes = require("./routes/paymentRoutes.js");
const analyticsRoutes =
  require("./routes/analyticsRoutes");
const studyRoutes =
  require("./routes/studyRoutes");

const app = express();



app.use(
  cors({
    origin: true,
    credentials: true
  })
);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
// Generated files may contain private media or backups; only authenticated media routes serve drafts.
app.use(
  "/api/analytics",
  analyticsRoutes
);
app.use("/api/auth", authRoutes);
app.use("/api/notifications",require("./routes/notificationRoutes"));
app.use("/api/payments", paymentRoutes);
app.use("/api/master-drive", masterDriveRoutes);
app.use("/api/employees", employeeRoutes);
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Laara Backend is running",
    service: "laara-backend"
  });
});
app.use(
  "/api/credentials",
  credentialRoutes
);
app.use(
  "/api/characters",
  characterRoutes
);
app.use(
  "/api/connections",
  connectionRoutes
);
app.use(
  "/api/execution",
  executionRoutes
);
app.use(
  "/api/study",
  studyRoutes
);

// Experimental cinematic pilot: intentionally unavailable unless explicitly enabled.
if (process.env.LAARA_ENABLE_CINEMATIC_PILOT === "true") {
  app.use("/api/cinematic", require("./routes/cinematicRoutes"));
  app.use("/api/cinematic-reel-plans", require("./routes/cinematicReelPlanRoutes"));
}

module.exports = app;