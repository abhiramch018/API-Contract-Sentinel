import mongoose from "mongoose";

export type MongoConnectionStatus = "connected" | "connecting" | "disconnected";

export class MongoConnectionError extends Error {
  constructor(message = "MongoDB connection could not be established.") {
    super(message);
    this.name = "MongoConnectionError";
  }
}

export interface MongoConnectionAdapter {
  readyState(): number;
  connect(uri: string): Promise<void>;
  disconnect(): Promise<void>;
  listenForErrors(onError: () => void, onDisconnect: () => void): void;
}

export interface MongoConnectionManager {
  status(): MongoConnectionStatus;
  isConnected(): boolean;
  connect(uri: string | undefined): Promise<void>;
  disconnect(): Promise<void>;
}

export function createMongoConnectionManager(
  adapter: MongoConnectionAdapter,
  onConnectionError: () => void = () => {},
  onDisconnected: () => void = () => {},
): MongoConnectionManager {
  let connectionPromise: Promise<void> | undefined;
  let listenersRegistered = false;

  const status = (): MongoConnectionStatus => {
    const state = adapter.readyState();
    if (state === 1) return "connected";
    if (state === 2) return "connecting";
    return "disconnected";
  };

  const registerListeners = (): void => {
    if (listenersRegistered) return;
    adapter.listenForErrors(onConnectionError, onDisconnected);
    listenersRegistered = true;
  };

  const connect = (uri: string | undefined): Promise<void> => {
    if (status() === "connected") return Promise.resolve();
    if (connectionPromise) return connectionPromise;
    if (typeof uri !== "string" || uri.trim().length === 0) {
      return Promise.reject(new MongoConnectionError("MONGODB_URI is not configured."));
    }

    registerListeners();
    const attempt = Promise.resolve().then(() => adapter.connect(uri)).then(() => {
      if (status() !== "connected") throw new MongoConnectionError();
    }).catch(() => {
      throw new MongoConnectionError();
    }).finally(() => {
      if (connectionPromise === attempt) connectionPromise = undefined;
    });
    connectionPromise = attempt;
    return attempt;
  };

  const disconnect = async (): Promise<void> => {
    if (status() === "disconnected") return;
    try {
      await adapter.disconnect();
    } catch {
      throw new MongoConnectionError("MongoDB could not be disconnected cleanly.");
    }
  };

  return {
    status,
    isConnected: () => status() === "connected",
    connect,
    disconnect,
  };
}

const mongooseAdapter: MongoConnectionAdapter = {
  readyState: () => mongoose.connection.readyState,
  connect: async (uri) => {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 10 });
  },
  disconnect: async () => {
    await mongoose.disconnect();
  },
  listenForErrors: (onError, onDisconnect) => {
    mongoose.connection.on("error", onError);
    mongoose.connection.on("disconnected", onDisconnect);
  },
};

export const mongoConnection = createMongoConnectionManager(
  mongooseAdapter,
  () => console.error("MongoDB connection error."),
  () => console.warn("MongoDB connection disconnected."),
);

export const connectToMongo = (uri = process.env.MONGODB_URI): Promise<void> =>
  mongoConnection.connect(uri);

export const disconnectFromMongo = (): Promise<void> => mongoConnection.disconnect();
