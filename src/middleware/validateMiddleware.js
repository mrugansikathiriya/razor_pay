const MAX_ORDER_AMOUNT = 100_000_000; // Safety cap: 100,000,000 paise (INR 10,00,000)
const CURRENCY_REGEX = /^[A-Z]{3}$/;
const RAZORPAY_ORDER_ID_REGEX = /^order_[A-Za-z0-9]+$/;
const RAZORPAY_PAYMENT_ID_REGEX = /^pay_[A-Za-z0-9]+$/;
const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;

const createValidationError = (message, errors) => {
    const error = new Error(message);
    error.statusCode = 400;
    if (errors && errors.length > 0) {
        error.errors = errors;
    }
    return error;
};

export const validateCreateOrder = (req, res, next) => {
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return next(createValidationError("Request body must be a valid JSON object."));
    }

    const errors = [];

    // Currency: optional, defaults to INR, 3-letter uppercase ISO code
    let currency = "INR";
    if (body.currency !== undefined) {
        if (typeof body.currency !== "string") {
            errors.push("currency must be a 3-letter string (e.g., 'INR').");
        } else {
            currency = body.currency.trim().toUpperCase();
            if (!CURRENCY_REGEX.test(currency)) {
                errors.push("currency must be a valid 3-letter ISO code (e.g., 'INR').");
            }
        }
    }

    // Amount: required integer in the smallest currency subunit (paise for INR)
    const { amount } = body;
    if (amount === undefined || amount === null) {
        errors.push("amount is required (in smallest currency subunit, e.g., paise for INR).");
    } else if (typeof amount !== "number" || !Number.isFinite(amount)) {
        errors.push("amount must be a finite number (e.g., 50000 for INR 500).");
    } else if (!Number.isInteger(amount)) {
        errors.push("amount must be an integer in the smallest currency subunit (paise for INR).");
    } else if (currency === "INR" && amount < 100) {
        errors.push("INR amount must be at least 100 paise (INR 1).");
    } else if (amount < 1) {
        errors.push("amount must be at least 1 currency subunit.");
    } else if (amount > MAX_ORDER_AMOUNT) {
        errors.push(`amount must not exceed ${MAX_ORDER_AMOUNT} subunits.`);
    }

    // Receipt: optional string, max 40 characters (Razorpay limit)
    let receipt;
    if (body.receipt !== undefined) {
        if (typeof body.receipt !== "string") {
            errors.push("receipt must be a string.");
        } else {
            const trimmedReceipt = body.receipt.trim();
            if (!trimmedReceipt) {
                errors.push("receipt cannot be empty if provided.");
            } else if (trimmedReceipt.length > 40) {
                errors.push("receipt must be 40 characters or fewer.");
            } else {
                receipt = trimmedReceipt;
            }
        }
    }

    if (errors.length > 0) {
        return next(createValidationError("Invalid order request.", errors));
    }

    req.validatedOrder = {
        amount,
        currency,
        ...(receipt ? { receipt } : {})
    };

    return next();
};

export const validateRazorpayOrderId = (req, res, next) => {
    const rawOrderId = req.params.razorpayOrderId?.trim();

    if (!rawOrderId || !RAZORPAY_ORDER_ID_REGEX.test(rawOrderId)) {
        return next(
            createValidationError(
                "Invalid razorpayOrderId format. Expected format like 'order_ABC123'."
            )
        );
    }

    req.params.razorpayOrderId = rawOrderId;
    return next();
};

export const validateVerifyPayment = (req, res, next) => {
    const body = req.body;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return next(createValidationError("Request body must be a valid JSON object."));
    }

    const errors = [];

    const razorpayOrderId =
        typeof body.razorpay_order_id === "string"
            ? body.razorpay_order_id.trim()
            : "";
    if (!razorpayOrderId || !RAZORPAY_ORDER_ID_REGEX.test(razorpayOrderId)) {
        errors.push("razorpay_order_id is required (expected format like 'order_ABC123').");
    }

    const razorpayPaymentId =
        typeof body.razorpay_payment_id === "string"
            ? body.razorpay_payment_id.trim()
            : "";
    if (!razorpayPaymentId || !RAZORPAY_PAYMENT_ID_REGEX.test(razorpayPaymentId)) {
        errors.push("razorpay_payment_id is required (expected format like 'pay_ABC123').");
    }

    const razorpaySignature =
        typeof body.razorpay_signature === "string"
            ? body.razorpay_signature.trim()
            : "";
    if (!razorpaySignature || !SHA256_HEX_REGEX.test(razorpaySignature)) {
        errors.push("razorpay_signature is required (expected 64-character hex HMAC-SHA256 signature).");
    }

    if (errors.length > 0) {
        return next(createValidationError("Invalid payment verification request.", errors));
    }

    req.validatedPayment = {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: razorpaySignature.toLowerCase()
    };

    return next();
};
