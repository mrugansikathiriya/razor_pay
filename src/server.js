
import "dotenv/config";

import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";

import env from "./config/env.js";
import connectDB, { disconnectDB } from "./config/db.js";
import "./config/razorpay.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import { handleWebhook } from "./controllers/webhookController.js";
import { notFoundHandler, errorHandler } from "./middleware/errorMiddleware.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "..", "public");

// Create Express application
const app = express();

// Security headers (registered first) with CSP allowing Razorpay Checkout SDK only.
// Note: 'unsafe-inline' is enabled for styles only because checkout.js applies inline modal styles.
app.use(
    helmet({
        crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "https://checkout.razorpay.com"],
                frameSrc: ["'self'", "https://api.razorpay.com", "https://checkout.razorpay.com"],
                connectSrc: ["'self'", "https://api.razorpay.com", "https://lumberjack.razorpay.com"],
                imgSrc: ["'self'", "data:", "https://cdn.razorpay.com", "https://*.razorpay.com"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                fontSrc: ["'self'", "data:"],
                objectSrc: ["'none'"],
                baseUri: ["'none'"],
                frameAncestors: ["'self'"]
            }
        }
    })
);

// CORS: always allow same-origin requests (e.g., /checkout.html), and restrict
// cross-origin browser requests to origins configured via CORS_ORIGIN.
const corsOptionsDelegate = (req, callback) => {
    const origin = req.get("origin");

    // Allow requests with no Origin header (e.g., Postman, curl, server-to-server)
    if (!origin) {
        return callback(null, { origin: false });
    }

    const normalizedOrigin = origin.replace(/\/+$/, "");
    const requestOrigin = `${req.protocol}://${req.get("host")}`;

    // Allow same-origin requests without granting cross-origin CORS headers
    if (normalizedOrigin === requestOrigin) {
        return callback(null, { origin: false });
    }

    if (env.corsOrigins.includes(normalizedOrigin)) {
        return callback(null, {
            origin: true,
            methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            credentials: true
        });
    }

    const error = new Error("CORS policy: Origin not allowed.");
    error.statusCode = 403;
    return callback(error);
};

app.use(cors(corsOptionsDelegate));

// Razorpay webhook route MUST receive the exact raw JSON bytes for signature verification.
// Registered before express.json() so the request body is not parsed prematurely.
app.post(
    "/api/payments/webhook",
    express.raw({ type: "application/json", limit: "256kb" }),
    handleWebhook
);

// Body parser with size limit for all other JSON routes
app.use(express.json({ limit: "100kb" }));

// Home API
app.get("/", (req, res) => {
    res.send("Razorpay Payment Demo Backend is Running!");
});

// Serve static test checkout page (e.g., http://localhost:5000/checkout.html)
app.use(express.static(publicDir));

// Health check API
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Backend is working successfully!"
    });
});

// Payment API routes
app.use("/api/payments", paymentRoutes);

// 404 handler and centralized error handler (must be registered after routes)
app.use(notFoundHandler);
app.use(errorHandler);

let server;
let isShuttingDown = false;

const shutdown = async (signal, exitCode = 0) => {
    if (isShuttingDown) {
        return;
    }
    isShuttingDown = true;

    console.log(`\n${signal} received. Shutting down gracefully...`);

    const forceExitTimer = setTimeout(() => {
        console.error("Graceful shutdown timed out. Forcing exit.");
        process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    try {
        if (server) {
            await new Promise((resolve, reject) => {
                server.close((err) => (err ? reject(err) : resolve()));
            });
            console.log("HTTP server closed.");
        }

        await disconnectDB();
        clearTimeout(forceExitTimer);
        process.exit(exitCode);
    } catch (error) {
        console.error("Error during shutdown:", error.message);
        clearTimeout(forceExitTimer);
        process.exit(1);
    }
};

process.on("SIGINT", () => shutdown("SIGINT", 0));
process.on("SIGTERM", () => shutdown("SIGTERM", 0));

process.on("unhandledRejection", (reason) => {
    console.error("Unhandled Rejection:", reason instanceof Error ? reason.message : reason);
    shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (error) => {
    console.error("Uncaught Exception:", error.message);
    shutdown("uncaughtException", 1);
});

// Start server after database connection
const startServer = async () => {
    try {
        await connectDB();

        server = app.listen(env.port, () => {
            console.log(`Server running in ${env.nodeEnv} mode on http://localhost:${env.port}`);
        });
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();
