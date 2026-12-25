const express = require("express");

const authMiddleware = require("../middleware/authMiddleware");

const {
  runEmployeeExecution,
  getExecution,
  downloadDraftMedia,
  getEmployeeExecutionHistory,
} = require("../controllers/executionController");

const router = express.Router();

router.use(authMiddleware);
router.post("/:executionId/report", require("../controllers/contentReportController").reportExecution);

router.post(
  "/employee/:employeeId/run",
  runEmployeeExecution
);

router.get(
  "/employee/:employeeId",
  getEmployeeExecutionHistory
);

router.get("/:executionId/media", downloadDraftMedia);

router.get(
  "/:executionId",
  getExecution
);

module.exports = router;