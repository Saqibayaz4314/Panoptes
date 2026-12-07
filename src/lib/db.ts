import mongoose, { type Mongoose } from "mongoose";

const MONGODB_URI = process.env.MONGODB_URI;

interface MongooseCache {
  conn: Promise<Mongoose> | null;
}

/**
 * Canonical global-cache pattern: during dev hot-reload Next.js wipes the
 * module registry but keeps `global`, so we stash the in-flight connection
 * promise there to avoid leaking a new connection on every reload.
 */
const globalForMongoose = globalThis as unknown as {
  mongoose?: MongooseCache;
};

const cached: MongooseCache = globalForMongoose.mongoose ?? { conn: null };
globalForMongoose.mongoose = cached;

export async function connectDB(): Promise<Mongoose> {
  if (!MONGODB_URI) {
    throw new Error("Missing MONGODB_URI environment variable");
  }

  if (cached.conn) {
    return cached.conn;
  }

  // Vercel serverless: Atlas Flex connections are pooled per instance, so
  // a large min pool accumulates idle sockets across short-lived lambdas
  // and bursts stall on connection establishment. Keep the pool small and
  // eager to close; local/Docker keeps the original defaults.
  const serverless = process.env.VERCEL === "1";
  const connectionPromise = mongoose.connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
    ...(serverless
      ? { minPoolSize: 0, maxPoolSize: 5, maxIdleTimeMS: 10000 }
      : { minPoolSize: 2, maxPoolSize: 10 }),
  });

  cached.conn = connectionPromise;

  try {
    return await connectionPromise;
  } catch (err) {
    // Reset on failure so the next call retries instead of caching a
    // rejected promise forever.
    cached.conn = null;
    throw err;
  }
}
