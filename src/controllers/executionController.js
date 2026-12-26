const { downloadCharacterReference } = require("../services/googleDriveService");
const {
  getExecutionById,
  getEmployeeExecutions,
} = require("../services/executionService");

const {
  runEmployee,
} = require("../engine/employeeEngine");

// ========================================
// RUN EMPLOYEE
// ========================================

const runEmployeeExecution = async (req, res) => {
  try {
    const userId = req.user?.userId;
    const employeeId = req.params.employeeId;

    // ========================================
    // AUTH CHECK
    // ========================================

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    // ========================================
    // EMPLOYEE ID CHECK
    // ========================================

    if (!employeeId) {
      return res.status(400).json({
        success: false,
        message: "Employee ID is required",
      });
    }

    // ========================================
    // INITIAL INPUT
    // ========================================

    const initialInput = req.body?.input || {};

    // ========================================
    // START EXECUTION IN BACKGROUND
    // ========================================

    const execution = await runEmployee(
      employeeId,
      userId,
      initialInput,
      {
        background: true,
      }
    );

    // ========================================
    // IMMEDIATE RESPONSE
    // ========================================

    return res.status(202).json({
      success: true,
      message: "Employee execution started",
      execution,
    });
  } catch (error) {
    console.error(
      "Run employee error:",
      error
    );

    const billingStatusMap = {
      EMPLOYEE_NOT_FOUND: 404,
        DRAFT_ONLY_REQUIRED: 409,

      ACCOUNT_NOT_FOUND: 404,

      ACCOUNT_NOT_ACTIVE: 403,

      EMPLOYEE_TRIAL_EXPIRED: 402,

      EMPLOYEE_TRIAL_COMPLETED: 402,

      EMPLOYEE_TRIAL_OUTPUT_LIMIT_REACHED: 402,

      EMPLOYEE_PAYMENT_DUE: 402,

      EMPLOYEE_NOT_AVAILABLE: 403,
      TESTER_ACCESS_EXPIRED: 403,
      TESTER_IMAGE_LIMIT_REACHED: 429,
      BETA_INVITE_REQUIRED: 403,

      TRIAL_USAGE_NOT_FOUND: 500,
    };

    const billingStatus =
      billingStatusMap[
        error.code ||
          error.message
      ];

    if (billingStatus) {
      return res.status(
        billingStatus
      ).json({
        success: false,
        message: ({DRAFT_ONLY_REQUIRED:"Choose Generate Only mode before using the web draft runner.",TESTER_ACCESS_EXPIRED:"Your 20-day tester access has expired.",TESTER_IMAGE_LIMIT_REACHED:"Your 3-image beta quota is used up.",BETA_INVITE_REQUIRED:"Beta invitation required. Contact Tech Shower."})[error.code||error.message] || error.message,
        code: error.code || error.message,
        billing:
          error.billing || null,
      });
    }

    return res.status(500).json({
      success: false,
      message:
        error.message ||
        "Employee execution failed",
    });
  }
};

// ========================================
// GET EXECUTION
// ========================================

const getExecution = async (
  req,
  res
) => {
  try {
    const execution =
      await getExecutionById({
        executionId:
          req.params.executionId,

        userId:
          req.user.userId,
      });

    if (!execution) {
      return res.status(404).json({
        success: false,
        message:
          "Execution not found",
      });
    }

    return res.json({
      success: true,
      execution,
    });
  } catch (error) {
    console.error(
      "Get execution error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Failed to fetch execution",
    });
  }
};

// ========================================
// EMPLOYEE EXECUTION HISTORY
// ========================================

const getEmployeeExecutionHistory =
  async (req, res) => {
    try {
      const executions =
        await getEmployeeExecutions({
          employeeId:
            req.params.employeeId,

          userId:
            req.user.userId,
        });

      return res.json({
        success: true,
        executions,
      });
    } catch (error) {
      console.error(
        "Get execution history error:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to fetch execution history",
      });
    }
  };

// Download only media recorded on an authenticated owner\x27s completed draft execution.
const downloadDraftMedia = async (req,res) => {
  try {
    const userId=req.user?.userId;
    if(!userId) return res.sendStatus(401);
    const execution=await getExecutionById({executionId:req.params.executionId,userId});
    const output=execution?.finalOutput;
    if(execution?.status!=="success" || output?.publicationStatus!=="READY_FOR_MANUAL_UPLOAD") return res.sendStatus(404);
    const preview=req.query.preview==="1";
    const fileId=preview && output.previewFileId ? output.previewFileId : output.googleDrive?.fileId;
    const mime=preview && output.previewFileId ? "image/jpeg" : output.googleDrive?.mimeType;
    if(!fileId || !["image/jpeg","image/png","image/webp","video/mp4"].includes(mime)) return res.sendStatus(404);
    const buffer=await downloadCharacterReference({userId,fileId});
    res.set({"Content-Type":mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
    return res.send(buffer);
  }catch(error){console.error("Draft download failed:",error.message);return res.status(502).json({message:"Unable to retrieve draft media"});}
};
module.exports = {
  downloadDraftMedia,
  runEmployeeExecution,
  getExecution,
  getEmployeeExecutionHistory,
};