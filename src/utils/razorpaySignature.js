import crypto from "node:crypto";

const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;

/**
 * Verifies a Razorpay Checkout payment signature using HMAC-SHA256
 * and constant-time comparison (timingSafeEqual) to prevent timing attacks.
 *
 * Expected payload format per Razorpay docs:
 *   `${razorpayOrderId}|${razorpayPaymentId}`
 */
export const verifyPaymentSignature = ({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    keySecret
}) => {
    if (
        !razorpayOrderId ||
        !razorpayPaymentId ||
        !razorpaySignature ||
        !keySecret
    ) {
        return false;
    }

    if (!SHA256_HEX_REGEX.test(razorpaySignature)) {
        return false;
    }

    const payload = `${razorpayOrderId}|${razorpayPaymentId}`;
    const expectedDigest = crypto
        .createHmac("sha256", keySecret)
        .update(payload)
        .digest();

    const receivedDigest = Buffer.from(razorpaySignature.toLowerCase(), "hex");

    if (expectedDigest.length !== receivedDigest.length) {
        return false;
    }

    return crypto.timingSafeEqual(expectedDigest, receivedDigest);
};

/**
 * Verifies a Razorpay webhook signature using HMAC-SHA256 over the EXACT raw request body
 * and constant-time comparison (timingSafeEqual).
 *
 * IMPORTANT: Always pass the unparsed raw Buffer/bytes, never JSON.stringify(req.body).
 * Webhook verification uses RAZORPAY_WEBHOOK_SECRET (separate from RAZORPAY_KEY_SECRET).
 */
export const verifyWebhookSignature = ({
    rawBody,
    signature,
    webhookSecret
}) => {
    if (!rawBody || !signature || !webhookSecret) {
        return false;
    }

    if (typeof signature !== "string" || !SHA256_HEX_REGEX.test(signature)) {
        return false;
    }

    if (!Buffer.isBuffer(rawBody) && typeof rawBody !== "string") {
        return false;
    }

    const expectedDigest = crypto
        .createHmac("sha256", webhookSecret)
        .update(rawBody)
        .digest();

    const receivedDigest = Buffer.from(signature.toLowerCase(), "hex");

    if (expectedDigest.length !== receivedDigest.length) {
        return false;
    }

    return crypto.timingSafeEqual(expectedDigest, receivedDigest);
};
