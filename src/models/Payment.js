
import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
    {
        orderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true,
            index: true
        },

        razorpayOrderId: {
            type: String,
            trim: true,
            index: true
        },

        razorpayPaymentId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true
        },

        // Stored in the smallest currency subunit (paise for INR; e.g., 50000 = INR 500).
        amount: {
            type: Number,
            required: true,
            min: [1, "Amount must be at least 1 currency subunit."],
            validate: [
                {
                    validator: Number.isInteger,
                    message: "Amount must be an integer in the smallest currency subunit (paise for INR)."
                },
                {
                    validator: function (value) {
                        const currency = (this.currency || this.get?.("currency") || "INR").toUpperCase();
                        return currency !== "INR" || value >= 100;
                    },
                    message: "INR amount must be at least 100 paise (INR 1)."
                }
            ]
        },

        currency: {
            type: String,
            default: "INR",
            uppercase: true,
            trim: true,
            minlength: 3,
            maxlength: 3
        },

        status: {
            type: String,
            enum: [
                "created",
                "authorized",
                "captured",
                "failed"
            ],
            default: "created",
            index: true
        },

        signatureVerified: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
