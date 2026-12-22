import env from "../config/env.js";

// Forward unmatched routes to the centralized error handler as a 404.
export const notFoundHandler = (req, res, next) => {
    const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
    error.statusCode = 404;
    next(error);
};

// Express 5 centralized error-handling middleware (4 parameters required).
export const errorHandler = (err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }

    let statusCode = Number.isInteger(err.statusCode)
        ? err.statusCode
        : Number.isInteger(err.status)
            ? err.status
            : 500;

    let message = err.message || "Internal server error";
    let errors = Array.isArray(err.errors) ? err.errors : undefined;

    // Malformed JSON request body
    if (err instanceof SyntaxError && statusCode === 400 && "body" in err) {
        message = "Invalid JSON payload.";
    } else if (err.name === "ValidationError" && err.errors) {
        // Mongoose schema validation error
        statusCode = 400;
        message = "Validation failed.";
        errors = Object.values(err.errors).map((e) => e.message);
    } else if (err.name === "CastError") {
        // Invalid Mongoose ObjectId or type cast
        statusCode = 400;
        message = `Invalid value for field '${err.path}'.`;
    } else if (err.code === 11000) {
        // MongoDB duplicate key error
        statusCode = 409;
        const fields = err.keyPattern ? Object.keys(err.keyPattern) : [];
        message =
            fields.length > 0
                ? `Duplicate value for field(s): ${fields.join(", ")}.`
                : "Resource already exists.";
    }

    // Never leak internal error details for 5xx errors in production.
    if (statusCode >= 500 && env.nodeEnv === "production") {
        message = "Internal server error.";
    }

    console.error(`[${req.method} ${req.originalUrl}] ${statusCode} - ${err.message}`);
    if (statusCode >= 500 && env.nodeEnv !== "production" && err.stack) {
        console.error(err.stack);
    }

    const response = {
        success: false,
        message
    };

    if (errors) {
        response.errors = errors;
    }

    return res.status(statusCode).json(response);
};
