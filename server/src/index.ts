import "dotenv/config";
import { httpServer } from "./realtime.js";
import { prisma } from "./db.js";

const port = Number(process.env.PORT) || 3001;

httpServer.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} reçu, arrêt du serveur...`);
  httpServer.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
