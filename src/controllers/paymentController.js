import crypto from "node:crypto";

import env from "../config/env.js";
import razorpay from "../config/razorpay.js";
import Order from "../models/Order.js";
import Payment from "../models/Payment.js";
import { verifyPaymentSignature } from "../utils/razorpaySignature.js";

const generateReceipt = () => `rcpt_${crypto.randomBytes(12).toString("hex")}`;

const formatOrderResponse = (order) => ({
    id: order._id,
    razorpayOrderId: order.razorpayOrderId,
    receipt: order.receipt,
    amount: order.amount,
    currency: order.currency,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt
});

const formatPaymentResponse = (payment) => ({
    id: payment._id,
    orderId: payment.orderId,
    razorpayOrderId: payment.razorpayOrderId,
    razorpayPaymentId: payment.razorpayPaymentId,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    signatureVerified: payment.signatureVerified,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt
});

// Return only the public Razorpay Key ID (NEVER return RAZORPAY_KEY_SECRET).
export const getPaymentConfig = (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            keyId: env.razorpay.keyId
        }
    });
};

// Create a Razorpay order and persist it in MongoDB.
export const createOrder = async (req, res) => {
    const { amount, currency, receipt } = req.validatedOrder;
    const orderReceipt = receipt || generateReceipt();

    // Check duplicate receipt before calling Razorpay to avoid orphan orders.
    if (receipt) {
        const existingOrder = await Order.exists({ receipt: orderReceipt });
        if (existingOrder) {
            const conflictError = new Error("An order with this receipt already exists.");
            conflictError.statusCode = 409;
            throw conflictError;
        }
    }

    let razorpayOrder;
    try {
        razorpayOrder = await razorpay.orders.create({
            amount,
            currency,
            receipt: orderReceipt
        });
    } catch (sdkError) {
        const status = Number.isInteger(sdkError?.statusCode) && sdkError.statusCode >= 400 && sdkError.statusCode < 600
            ? sdkError.statusCode
            : 502;
        const description = sdkError?.error?.description || "Failed to create order with Razorpay.";
        const error = new Error(description);
        error.statusCode = status;
        throw error;
    }

    let savedOrder;
    try {
        savedOrder = await Order.create({
            razorpayOrderId: razorpayOrder.id,
            receipt: razorpayOrder.receipt || orderReceipt,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            status: razorpayOrder.status || "created"
        });
    } catch (dbError) {
        console.error(
            `Order created in Razorpay (${razorpayOrder.id}) but failed to save in MongoDB:`,
            dbError.message
        );
        throw dbError;
    }

    return res.status(201).json({
        success: true,
        message: "Razorpay order created successfully.",
        data: {
            ...formatOrderResponse(savedOrder),
            keyId: env.razorpay.keyId
        }
    });
};

// Fetch an order from MongoDB by its Razorpay order ID.
export const getOrderByRazorpayId = async (req, res) => {
    const { razorpayOrderId } = req.params;
    const order = await Order.findOne({ razorpayOrderId }).lean();

    if (!order) {
        const notFoundError = new Error("Order not found.");
        notFoundError.statusCode = 404;
        throw notFoundError;
    }

    return res.status(200).json({
        success: true,
        data: formatOrderResponse(order)
    });
};

// Verify Razorpay Checkout payment signature and record the verified payment idempotently.
export const verifyPayment = async (req, res) => {
    const {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature
    } = req.validatedPayment;

    const order = await Order.findOne({ razorpayOrderId });
    if (!order) {
        const notFoundError = new Error("Order not found.");
        notFoundError.statusCode = 404;
        throw notFoundError;
    }

    // Cryptographically verify HMAC-SHA256(order_id|payment_id, key_secret) in constant time.
    const isValidSignature = verifyPaymentSignature({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        keySecret: env.razorpay.keySecret
    });

    if (!isValidSignature) {
        const invalidError = new Error("Invalid payment signature.");
        invalidError.statusCode = 400;
        throw invalidError;
    }

    // Check if this payment ID was already processed (idempotency & cross-order protection).
    const existingPayment = await Payment.findOne({ razorpayPaymentId });
    if (existingPayment) {
        if (existingPayment.orderId.toString() !== order._id.toString()) {
            const conflictError = new Error(
                "Payment ID is already associated with another order."
            );
            conflictError.statusCode = 409;
            throw conflictError;
        }

        // Ensure order status reflects paid if a previous attempt saved the payment before order update.
        if (order.status !== "paid") {
            order.status = "paid";
            await order.save();
        }

        return res.status(200).json({
            success: true,
            message: "Payment already verified.",
            data: {
                order: formatOrderResponse(order),
                payment: formatPaymentResponse(existingPayment)
            }
        });
    }

    // Save verified payment first (unique index on razorpayPaymentId prevents race duplicates).
    // Marked "authorized" here; Phase 4 webhooks (payment.captured / payment.failed) confirm final capture.
    let payment;
    try {
        payment = await Payment.create({
            orderId: order._id,
            razorpayOrderId: order.razorpayOrderId,
            razorpayPaymentId,
            amount: order.amount,
            currency: order.currency,
            status: "authorized",
            signatureVerified: true
        });
    } catch (dbError) {
        if (dbError?.code === 11000) {
            const concurrentPayment = await Payment.findOne({ razorpayPaymentId });
            if (concurrentPayment && concurrentPayment.orderId.toString() === order._id.toString()) {
                return res.status(200).json({
                    success: true,
                    message: "Payment already verified.",
                    data: {
                        order: formatOrderResponse(order),
                        payment: formatPaymentResponse(concurrentPayment)
                    }
                });
            }
            const conflictError = new Error(
                "Payment ID is already associated with another order."
            );
            conflictError.statusCode = 409;
            throw conflictError;
        }
        throw dbError;
    }

    // Update order status to paid without downgrading an already-paid order.
    const updatedOrder = await Order.findOneAndUpdate(
        { _id: order._id, status: { $ne: "paid" } },
        { $set: { status: "paid" } },
        { returnDocument: "after" }
    ) || order;

    return res.status(200).json({
        success: true,
        message: "Payment verified successfully.",
        data: {
            order: formatOrderResponse(updatedOrder),
            payment: formatPaymentResponse(payment)
        }
    });
};

// Fetch all payment records associated with a Razorpay order ID.
export const getPaymentsByOrderId = async (req, res) => {
    const { razorpayOrderId } = req.params;
    const order = await Order.findOne({ razorpayOrderId }).lean();

    if (!order) {
        const notFoundError = new Error("Order not found.");
        notFoundError.statusCode = 404;
        throw notFoundError;
    }

    const payments = await Payment.find({ orderId: order._id })
        .sort({ createdAt: -1 })
        .lean();

    return res.status(200).json({
        success: true,
        data: {
            order: formatOrderResponse(order),
            payments: payments.map(formatPaymentResponse)
        }
    });
};
