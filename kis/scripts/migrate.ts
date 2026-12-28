import { getDb, migrate } from "../src/server/db";
const db = await getDb(); await migrate(db); console.log("סכמת המסד מעודכנת"); await db.close(); process.exit(0);
