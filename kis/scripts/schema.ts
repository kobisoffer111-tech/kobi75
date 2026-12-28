import { writeFileSync } from "node:fs";
import { schemaSql } from "../src/server/schema";
writeFileSync("docs/schema.sql", `-- נוצר אוטומטית מתוך src/server/schema.ts (npm run schema). לא לערוך ידנית.\n${schemaSql()}\n`);
