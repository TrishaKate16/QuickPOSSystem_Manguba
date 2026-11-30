import { sequelize } from "./models/index.js";
import { ensureIntegratedSchema } from "./models/ensureIntegratedSchema.js";

try {
  await sequelize.authenticate();
  await ensureIntegratedSchema();
  console.log("✅ Connected to MySQL and applied additive QuickPOS schema updates");
} catch (error) {
  console.error("❌ Migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
