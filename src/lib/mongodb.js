import mongoose from "mongoose";

let cached = global.mongooseConnection;

if (!cached) {
  cached = { connection: null, promise: null };
  global.mongooseConnection = cached;
}

export default async function connectToDatabase() {
  const mongoUrl = process.env.MONGODB_URI;
  if (!mongoUrl) throw new Error("Missing required server setting: MONGODB_URI.");
  if (cached.connection) return cached.connection;

  if (!cached.promise) {
    cached.promise = mongoose.connect(mongoUrl, { bufferCommands: false, serverSelectionTimeoutMS: 10000 });
  }

  try {
    cached.connection = await cached.promise;
    return cached.connection;
  } catch {
    cached.promise = null;
    throw new Error("MongoDB Atlas could not be reached. Check MONGODB_URI and your Atlas network access list.");
  }
}
