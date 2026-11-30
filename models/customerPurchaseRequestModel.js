import { DataTypes } from "sequelize";
import { sequelize } from "./db.js";

export const CustomerPurchaseRequest = sequelize.define(
  "CustomerPurchaseRequest",
  {
    request_id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    customer_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "users", key: "user_id" },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    claimed_by: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "users", key: "user_id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    sale_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "sales", key: "sale_id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    status: {
      type: DataTypes.ENUM("pending", "claimed", "completed"),
      allowNull: false,
      defaultValue: "pending",
    },
  },
  {
    tableName: "customer_purchase_requests",
    timestamps: true,
    indexes: [
      { fields: ["status", "createdAt"] },
      { fields: ["claimed_by", "status"] },
    ],
  }
);

export const CustomerPurchaseRequestItem = sequelize.define(
  "CustomerPurchaseRequestItem",
  {
    request_item_id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    request_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "customer_purchase_requests", key: "request_id" },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    product_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "products", key: "product_id" },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
    },
    product_name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    unit: {
      type: DataTypes.STRING(40),
      allowNull: false,
      defaultValue: "pcs",
    },
    quantity: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    unit_price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
  },
  {
    tableName: "customer_purchase_request_items",
    timestamps: true,
  }
);
