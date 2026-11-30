import { Sequelize } from "sequelize";
import { sequelize } from "./models/index.js";
import { ensureIntegratedSchema } from "./models/ensureIntegratedSchema.js";

const database = process.env.DB_NAME || "quickpos_db";
const username = process.env.DB_USER || "root";
const password = process.env.DB_PASSWORD || "";
const host = process.env.DB_HOST || "localhost";
const port = Number(process.env.DB_PORT || 3306);

const rootSequelize = new Sequelize("", username, password, {
  host,
  port,
  dialect: "mysql",
  logging: false,
});

try {
  await rootSequelize.authenticate();
  await rootSequelize.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  console.log(`✅ Database "${database}" is ready`);

  await sequelize.authenticate();
  await ensureIntegratedSchema();
  console.log("✅ Connected to MySQL and applied additive QuickPOS schema updates");
} catch (error) {
  console.error("❌ Migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await rootSequelize.close();
  await sequelize.close();
}
