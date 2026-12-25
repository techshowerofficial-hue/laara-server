const express = require("express");

const {
  createCredential,
  getCredentials,
  deleteCredential
} = require("../controllers/credentialController");

const router = express.Router();
const auth = require("../middleware/authMiddleware");
const User = require("../models/User");

// These credentials are server-owned/shared configuration, not user connections.
router.use(auth);
router.use(async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId).select("role status").lean();
    if (!user || user.role !== "ADMIN" || user.status !== "ACTIVE") {
      return res.status(403).json({success:false,message:"Administrator access required"});
    }
    next();
  } catch {
    return res.status(503).json({success:false,message:"Authorization check unavailable"});
  }
});

router.post(
  "/",
  createCredential
);

router.get(
  "/",
  getCredentials
);

router.delete(
  "/:id",
  deleteCredential
);

module.exports = router;