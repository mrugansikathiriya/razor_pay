const REQUIRED_ENV_VARS = [
    "MONGODB_URI",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET"
];

const parsePort = (rawPort) => {
    if (!rawPort) {
        return 5000;
    }

    const port = Number(rawPort);

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Invalid PORT environment variable. Must be an integer between 1 and 65535.");
    }

    return port;
};

const parseCorsOrigins = (rawOrigins) => {
    if (!rawOrigins || !rawOrigins.trim()) {
        return [];
    }

    return rawOrigins
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean);
};

export const validateEnv = () => {
    const missing = REQUIRED_ENV_VARS.filter(
        (key) => !process.env[key] || !process.env[key].trim()
    );

    if (missing.length > 0) {
        throw new Error(
            `Missing required environment variable(s): ${missing.join(", ")}`
        );
    }

    const mongodbUri = process.env.MONGODB_URI.trim();
    if (
        !mongodbUri.startsWith("mongodb://") &&
        !mongodbUri.startsWith("mongodb+srv://")
    ) {
        throw new Error(
            "Invalid MONGODB_URI format. Must start with 'mongodb://' or 'mongodb+srv://'."
        );
    }

    const nodeEnv = (process.env.NODE_ENV || "development").trim();
    const port = parsePort(process.env.PORT?.trim());
    const corsOrigins = parseCorsOrigins(process.env.CORS_ORIGIN);

    const razorpayKeyId = process.env.RAZORPAY_KEY_ID.trim();
    const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET.trim();

    if (
        !razorpayKeyId.startsWith("rzp_test_") &&
        !razorpayKeyId.startsWith("rzp_live_")
    ) {
        throw new Error(
            "Invalid RAZORPAY_KEY_ID format. Expected prefix 'rzp_test_' or 'rzp_live_'."
        );
    }

    if (nodeEnv !== "production" && razorpayKeyId.startsWith("rzp_live_")) {
        console.warn(
            "Warning: Live Razorpay credentials detected outside production. Use rzp_test_ keys for development."
        );
    }

    if (corsOrigins.length === 0) {
        console.warn(
            "Warning: CORS_ORIGIN is not set. Cross-origin browser requests will be blocked."
        );
    }

    // Webhook secret is kept separate from API credentials (used only for webhook verification).
    const razorpayWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || "";

    return Object.freeze({
        nodeEnv,
        port,
        mongodbUri,
        corsOrigins: Object.freeze(corsOrigins),
        // Never return or log razorpay.keySecret or webhookSecret in API responses.
        razorpay: Object.freeze({
            keyId: razorpayKeyId,
            keySecret: razorpayKeySecret
        }),
        webhook: Object.freeze({
            secret: razorpayWebhookSecret
        })
    });
};

const env = validateEnv();

export default env;
