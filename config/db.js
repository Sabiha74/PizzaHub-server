import mongoose from "mongoose";

const connectDB = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) {
    throw new Error(
      "MongoDB URI is not configured: set MONGODB_URI (or MONGO_URI) in server/.env"
    );
  }
  await mongoose.connect(uri);
  console.log("MongoDB Connected Successfully");
};

export default connectDB;
