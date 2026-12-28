// יוצר מפתחות חדשים ומדפיס אותם. שום דבר לא נשמר לקובץ ולא נשלח לשום מקום.
import { randomBytes } from "node:crypto";
import webpush from "web-push";
const v = webpush.generateVAPIDKeys();
console.log(`KIS_ENCRYPTION_KEY=${randomBytes(32).toString("base64")}\nKIS_SETUP_CODE=${randomBytes(9).toString("base64url")}\nCRON_SECRET=${randomBytes(24).toString("base64url")}\nVAPID_PUBLIC_KEY=${v.publicKey}\nVAPID_PRIVATE_KEY=${v.privateKey}`);
console.error("\nשמור את KIS_ENCRYPTION_KEY גם במנהל סיסמאות. בלעדיו אי אפשר לפענח את המסד.");
