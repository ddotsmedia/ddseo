import { getPool } from "@ddseo/db";
import { createApp } from "./app.js";

const app = await createApp(getPool());
await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? "127.0.0.1");
