
import mongoose from "mongoose";

const isValidMongoUri = (uri) =>
    typeof uri === "string" &&
    (uri.startsWith("mongodb://") || uri.startsWith("mongodb+srv://"));

const connectDB = async () => {
    const uri = process.env.MONGODB_URI?.trim();

    if (!uri) {
        throw new Error("MONGODB_URI is missing. Please set it in your .env file.");
    }

    if (!isValidMongoUri(uri)) {
        throw new Error(
            "Invalid MONGODB_URI format. Must start with 'mongodb://' or 'mongodb+srv://'."
        );
    }

    try {
        console.log("Connecting to MongoDB...");

        await mongoose.connect(uri, {
            serverSelectionTimeoutMS: 10000
        });

        console.log("MongoDB connected successfully!");
    } catch (error) {
        console.error("MongoDB connection failed!");
        console.error("Error name:", error.name);
        console.error("Error message:", error.message);

        throw error;
    }
};

export const disconnectDB = async () => {
    if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close();
        console.log("MongoDB connection closed.");
    }
};

export default connectDB;
