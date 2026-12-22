
import Razorpay from "razorpay";
import env from "./env.js";

// Initialize Razorpay SDK using validated server-side credentials.
// Note: keySecret must NEVER be exposed in API responses, logs, or frontend code.
// Webhook signature verification uses a separate RAZORPAY_WEBHOOK_SECRET in env.webhook.
const razorpay = new Razorpay({
    key_id: env.razorpay.keyId,
    key_secret: env.razorpay.keySecret
});

console.log("Razorpay SDK initialized successfully!");

export default razorpay;
