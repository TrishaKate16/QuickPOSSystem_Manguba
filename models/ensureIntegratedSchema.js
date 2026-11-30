import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";

const userColumns = {
  name: { type: DataTypes.STRING(120), allowNull: true },
  email: { type: DataTypes.STRING(190), allowNull: true },
  account_status: {
    type: DataTypes.ENUM("active", "deactivated"),
    allowNull: false,
    defaultValue: "active",
  },
};

const productColumns = {
  sku: { type: DataTypes.STRING(80), allowNull: true },
  brand: { type: DataTypes.STRING(80), allowNull: true },
  barcode: { type: DataTypes.STRING(80), allowNull: true },
  unit: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "pcs" },
  image_url: { type: DataTypes.STRING(255), allowNull: true },
  expiry_date: { type: DataTypes.DATEONLY, allowNull: true },
  is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
};

const saleColumns = {
  customer_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: { model: "users", key: "user_id" },
    onUpdate: "CASCADE",
    onDelete: "SET NULL",
  },
  payment_method: {
    type: DataTypes.ENUM("cash", "card", "e_wallet"),
    allowNull: false,
    defaultValue: "cash",
  },
  status: {
    type: DataTypes.ENUM("completed", "cancelled"),
    allowNull: false,
    defaultValue: "completed",
  },
};

const ensureColumns = async (tableName, columns) => {
  const queryInterface = sequelize.getQueryInterface();
  const existing = await queryInterface.describeTable(tableName);
  for (const [columnName, definition] of Object.entries(columns)) {
    if (!existing[columnName]) {
      await queryInterface.addColumn(tableName, columnName, definition);
    }
  }
};

const ensureSingleUniqueIndex = async (tableName, columnName, indexName) => {
  const queryInterface = sequelize.getQueryInterface();
  let matches = (await queryInterface.showIndex(tableName)).filter(
    (index) =>
      index.unique &&
      index.fields.length === 1 &&
      index.fields[0].attribute === columnName
  );

  if (!matches.length) {
    await queryInterface.addIndex(tableName, [columnName], {
      name: indexName,
      unique: true,
    });
    matches = (await queryInterface.showIndex(tableName)).filter(
      (index) =>
        index.unique &&
        index.fields.length === 1 &&
        index.fields[0].attribute === columnName
    );
  }

  for (const duplicate of matches.slice(1)) {
    await queryInterface.removeIndex(tableName, duplicate.name);
  }
};

export const ensureIntegratedSchema = async () => {
  await sequelize.sync();
  const queryInterface = sequelize.getQueryInterface();

  await ensureColumns("users", userColumns);
  await ensureColumns("products", productColumns);
  await ensureColumns("sales", saleColumns);

  const users = await queryInterface.describeTable("users");
  const roleType = String(users.role.type).toLowerCase();
  const supportedRoles = ["administrator", "cashier", "staff", "customer"];
  const hasAllSupportedRoles = supportedRoles.every((role) =>
    roleType.includes(role)
  );
  const [unsupportedAccounts] = await sequelize.query(
    "SELECT role, COUNT(*) AS account_count FROM users WHERE role NOT IN ('Administrator', 'Cashier', 'Staff', 'Customer') GROUP BY role"
  );
  if (unsupportedAccounts.length) {
    throw new Error(
      `Cannot remove unsupported roles while accounts still use them: ${unsupportedAccounts
        .map((row) => row.role)
        .join(", ")}`
    );
  }
  if (!hasAllSupportedRoles || roleType.includes("store manager")) {
    await queryInterface.changeColumn("users", "role", {
      type: DataTypes.ENUM(
        "Administrator",
        "Cashier",
        "Staff",
        "Customer"
      ),
      allowNull: false,
    });
  }

  const products = await queryInterface.describeTable("products");
  if (!String(products.stock_quantity.type).toLowerCase().includes("decimal")) {
    await queryInterface.changeColumn("products", "stock_quantity", {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0,
    });
  }

  const saleDetails = await queryInterface.describeTable("sale_details");
  if (!String(saleDetails.quantity.type).toLowerCase().includes("decimal")) {
    await queryInterface.changeColumn("sale_details", "quantity", {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    });
  }

  await ensureSingleUniqueIndex("users", "username", "users_username_unique");
  await ensureSingleUniqueIndex("users", "email", "users_email_unique");
  await ensureSingleUniqueIndex("products", "sku", "products_sku_unique");
};
