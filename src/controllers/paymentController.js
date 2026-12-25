const crypto = require("crypto");
const razorpay = require("../config/razorpay");
const Payment = require("../models/Payment");
const Employee = require("../models/Employee");
const User = require("../models/User");

const createPaymentOrder = async (req, res) => {
  try {
    if (process.env.LAARA_ENABLE_PAYMENTS !== "true" || !razorpay) return res.status(503).json({success:false,message:"Payments are not enabled during beta"});
    const user = await User.findById(req.user.userId).select("accountType");
    if (user?.accountType === "TESTER") return res.status(403).json({success:false,message:"Tester access is free"});
    const { employeeId, workId, type } = req.body;
    const employee = employeeId && await Employee.findOne({_id:employeeId,userId:req.user.userId});
    const amount = employee?.billing?.salary;

    if (!employee || type !== "SALARY" || amount === undefined) {
      return res.status(400).json({
        success: false,
        message: "An owned employee with a valid salary is required",
      });
    }

    if (!["SALARY", "WORK"].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment type",
      });
    }

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid amount",
      });
    }

    const options = {
      amount: Math.round(numericAmount * 100),
      currency: "INR",
      receipt: `laara_${Date.now()}`,
    };

    const order = await razorpay.orders.create(options);

    const payment = await Payment.create({
      userId: req.user.userId,
      employeeId: employeeId || null,
      workId: workId || null,
      type,
      amount: numericAmount,
      razorpayOrderId: order.id,
      status: "CREATED",
    });

    return res.status(201).json({
      success: true,
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
      },
      paymentId: payment._id,
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error("CREATE PAYMENT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create payment order",
    });
  }
};

const verifyPayment = async (req, res) => {
  try {
    if (process.env.LAARA_ENABLE_PAYMENTS !== "true" || !razorpay) return res.status(503).json({success:false,message:"Payments are not enabled during beta"});
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment verification data is incomplete",
      });
    }

    const payment = await Payment.findOne({
      razorpayOrderId: razorpay_order_id,
      userId: req.user.userId,
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found",
      });
    }

    // Prevent verifying same payment again
    if (payment.status === "PAID") {
      return res.json({
        success: true,
        message: "Payment already verified",
        payment,
      });
    }

    const body =
      razorpay_order_id + "|" + razorpay_payment_id;

    const expectedSignature = crypto
      .createHmac(
        "sha256",
        process.env.RAZORPAY_KEY_SECRET
      )
      .update(body)
      .digest("hex");

    if (expectedSignature !== razorpay_signature) {
      payment.status = "FAILED";
      await payment.save();

      return res.status(400).json({
        success: false,
        message: "Invalid payment signature",
      });
    }

    payment.status = "PAID";
    payment.razorpayPaymentId = razorpay_payment_id;
    payment.razorpaySignature = razorpay_signature;

    await payment.save();

    return res.json({
      success: true,
      message: "Payment verified successfully",
      payment,
    });
  } catch (error) {
    console.error("VERIFY PAYMENT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Payment verification failed",
    });
  }
};

module.exports = {
  createPaymentOrder,
  verifyPayment,
};