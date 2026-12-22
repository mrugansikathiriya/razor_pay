import { Router } from "express";

import {
    getPaymentConfig,
    createOrder,
    getOrderByRazorpayId,
    verifyPayment,
    getPaymentsByOrderId
} from "../controllers/paymentController.js";
import {
    validateCreateOrder,
    validateRazorpayOrderId,
    validateVerifyPayment
} from "../middleware/validateMiddleware.js";

const router = Router();

// Public configuration (exposes only RAZORPAY_KEY_ID, never the secret)
router.get("/config", getPaymentConfig);

// Create a Razorpay order (amount expected in integer subunits, e.g., paise for INR)
router.post("/create-order", validateCreateOrder, createOrder);

// Verify a Razorpay Checkout payment signature (HMAC-SHA256 with timingSafeEqual)
router.post("/verify", validateVerifyPayment, verifyPayment);

// Fetch order details by Razorpay order ID
router.get("/orders/:razorpayOrderId", validateRazorpayOrderId, getOrderByRazorpayId);

// Fetch payment records linked to a Razorpay order ID
router.get("/orders/:razorpayOrderId/payments", validateRazorpayOrderId, getPaymentsByOrderId);

export default router;
