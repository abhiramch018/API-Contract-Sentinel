
import dotenv from "dotenv";
import app from "./app";
import {
  connectToMongo,
  disconnectFromMongo,
  MongoConnectionError,
} from "./database/mongoConnection";

dotenv.config();

const PORT = process.env.PORT || 5000;

async function startServer(): Promise<void> {
  try {
    await connectToMongo();
  } catch (error) {
    const message = error instanceof MongoConnectionError
      ? error.message
      : "MongoDB startup connection failed.";
    console.error(`API Contract Sentinel startup aborted: ${message}`);
    process.exitCode = 1;
    return;
  }

  const server = app.listen(PORT, () => {
    console.log(`API Contract Sentinel server running on port ${PORT}`);
  });
  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(() => {
      void disconnectFromMongo().catch(() => {
        console.error("MongoDB shutdown did not complete cleanly.");
        process.exitCode = 1;
      });
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void startServer();
