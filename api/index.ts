import { attachDatabasePool } from "@vercel/functions";
import { app } from "../backend/src/app.js";
import { pool } from "../backend/src/db.js";

attachDatabasePool(pool);

export default {
  fetch: app.fetch,
};
