import env from "../config/env.js";
import Order from "../models/Order.js";
import Payment from "../models/Payment.js";
import { verifyWebhookSignature } from "../utils/razorpaySignature.js";

const isValidOrderMatch = (order, paymentEntity) => {
    const entityAmount = paymentEntity?.amount;
    const entityCurrency =
        typeof paymentEntity?.currency === "string"
            ? paymentEntity.currency.trim().toUpperCase()
            : undefined;

    if (entityAmount !== order.amount) {
        return false;
    }
    if (entityCurrency && entityCurrency !== order.currency) {
        return false;
    }
    return true;
};

const upsertPaymentStatus = async ({
    order,
    razorpayPaymentId,
    nextStatus,
    allowedExistingStatuses,
    markVerified
}) => {
    const existing = await Payment.findOne({ razorpayPaymentId });

    if (existing) {
        if (existing.orderId.toString() !== order._id.toString()) {
            console.warn(
                `Webhook skipped: payment ${razorpayPaymentId} already linked to another order.`
            );
            return { conflict: true };
        }

        // Prevent status downgrades / out-of-order overwrites.
        if (!allowedExistingStatuses.includes(existing.status)) {
            return { payment: existing, unchanged: true };
        }

        existing.status = nextStatus;
        if (markVerified) {
            existing.signatureVerified = true;
        }
        await existing.save();
        return { payment: existing };
    }

    try {
        const payment = await Payment.create({
            orderId: order._id,
            razorpayOrderId: order.razorpayOrderId,
            razorpayPaymentId,
            amount: order.amount,
            currency: order.currency,
            status: nextStatus,
            signatureVerified: Boolean(markVerified)
        });
        return { payment };
    } catch (dbError) {
        if (dbError?.code === 11000) {
            // Concurrent delivery race: retry safely as an existing record.
            return { raceIgnored: true };
        }
        throw dbError;
    }
};

// Handle Razorpay webhook events using the exact raw request body and RAZORPAY_WEBHOOK_SECRET.
export const handleWebhook = async (req, res) => {
    // Fail closed if the separate webhook secret has not been configured.
    if (!env.webhook.secret) {
        const error = new Error("Webhook secret is not configured.");
        error.statusCode = 503;
        throw error;
    }

    const signature = req.get("x-razorpay-signature")?.trim();
    const eventId = req.get("x-razorpay-event-id")?.trim() || "unknown";

    if (!signature) {
        const error = new Error("Missing X-Razorpay-Signature header.");
        error.statusCode = 400;
        throw error;
    }

    if (!Buffer.isBuffer(req.body)) {
        const error = new Error("Expected raw JSON webhook payload.");
        error.statusCode = 400;
        throw error;
    }

    // Verify HMAC-SHA256 signature against the exact raw bytes in constant time.
    const isValid = verifyWebhookSignature({
        rawBody: req.body,
        signature,
        webhookSecret: env.webhook.secret
    });

    if (!isValid) {
        const error = new Error("Invalid webhook signature.");
        error.statusCode = 400;
        throw error;
    }

    let payload;
    try {
        payload = JSON.parse(req.body.toString("utf8"));
    } catch {
        const error = new Error("Invalid JSON webhook payload.");
        error.statusCode = 400;
        throw error;
    }

    const eventType = payload?.event;
    if (!eventType || typeof eventType !== "string") {
        const error = new Error("Webhook payload is missing event type.");
        error.statusCode = 400;
        throw error;
    }

    console.log(`Webhook received: event=${eventType}, eventId=${eventId}`);

    if (eventType === "payment.authorized") {
        const paymentEntity = payload?.payload?.payment?.entity;
        const razorpayOrderId = paymentEntity?.order_id;
        const razorpayPaymentId = paymentEntity?.id;

        if (!razorpayOrderId || !razorpayPaymentId) {
            return res.status(200).json({ success: true, received: true, ignored: true });
        }

        const order = await Order.findOne({ razorpayOrderId });
        if (!order || !isValidOrderMatch(order, paymentEntity)) {
            console.warn(`Webhook ${eventType} ignored for order=${razorpayOrderId} (not found or mismatch).`);
            return res.status(200).json({ success: true, received: true, ignored: true });
        }

        await upsertPaymentStatus({
            order,
            razorpayPaymentId,
            nextStatus: "authorized",
            allowedExistingStatuses: ["created", "failed"],
            markVerified: true
        });

        await Order.findOneAndUpdate(
            { _id: order._id, status: "created" },
            { $set: { status: "attempted" } }
        );

        return res.status(200).json({ success: true, received: true, event: eventType });
    }

    if (eventType === "payment.captured") {
        const paymentEntity = payload?.payload?.payment?.entity;
        const razorpayOrderId = paymentEntity?.order_id;
        const razorpayPaymentId = paymentEntity?.id;

        if (!razorpayOrderId || !razorpayPaymentId) {
            return res.status(200).json({ success: true, received: true, ignored: true });
        }

        const order = await Order.findOne({ razorpayOrderId });
        if (!order || !isValidOrderMatch(order, paymentEntity)) {
            console.warn(`Webhook ${eventType} ignored for order=${razorpayOrderId} (not found or mismatch).`);
            return res.status(200).json({ success: true, received: true, ignored: true });
        }

        await upsertPaymentStatus({
            order,
            razorpayPaymentId,
            nextStatus: "captured",
            allowedExistingStatuses: ["created", "authorized", "failed"],
            markVerified: true
        });

        await Order.findOneAndUpdate(
            { _id: order._id, status: { $ne: "paid" } },
            { $set: { status: "paid" } }
        );

        return res.status(200).json({ success: true, received: true, event: eventType });
    }

    if (eventType === "payment.failed") {
        const paymentEntity = payload?.payload?.payment?.entity;
        const razorpayOrderId = paymentEntity?.order_id;
        const razorpayPaymentId = paymentEntity?.id;

        if (!razorpayOrderId || !razorpayPaymentId) {
            return res.status(200).json({ success: true, received: true, ignored: true });
        }

        const order = await Order.findOne({ razorpayOrderId });
        if (!order) {
            console.warn(`Webhook ${eventType} ignored for order=${razorpayOrderId} (not found).`);
            return res.status(200).json({ success: true, received: true, ignored: true });
        }

        await upsertPaymentStatus({
            order,
            razorpayPaymentId,
            nextStatus: "failed",
            allowedExistingStatuses: ["created"],
            markVerified: false
        });

        // Never downgrade a paid order due to an out-of-order failed payment event.
        await Order.findOneAndUpdate(
            { _id: order._id, status: { $ne: "paid" } },
            { $set: { status: "failed" } }
        );

        return res.status(200).json({ success: true, received: true, event: eventType });
    }

    if (eventType === "order.paid") {
        const orderEntity = payload?.payload?.order?.entity;
        const razorpayOrderId = orderEntity?.id;

        if (razorpayOrderId) {
            await Order.findOneAndUpdate(
                { razorpayOrderId, status: { $ne: "paid" } },
                { $set: { status: "paid" } }
            );
        }

        return res.status(200).json({ success: true, received: true, event: eventType });
    }

    // Acknowledge unhandled valid events so Razorpay does not keep retrying them.
    return res.status(200).json({
        success: true,
        received: true,
        event: eventType,
        ignored: true
    });
};
