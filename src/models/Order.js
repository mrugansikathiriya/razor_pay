
import mongoose from "mongoose";

const orderSchema = new mongoose.Schema(
    {
        razorpayOrderId: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },

        receipt: {
            type: String,
            trim: true,
            maxlength: 40,
            unique: true,
            sparse: true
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
            enum: ["created", "attempted", "paid", "failed"],
            default: "created",
            index: true
        }
    },
    {
        timestamps: true
    }
);

const Order = mongoose.model("Order", orderSchema);

export default Order;
