import { sequelize } from "./db.js";
import { User } from "./userModel.js";
import { Category } from "./categoryModel.js";
import { Product } from "./productModel.js";
import { Sale } from "./saleModel.js";
import { SaleDetail } from "./saleDetailModel.js";
import { StockMovement } from "./stockMovementModel.js";
import { AuditLog } from "./auditLogModel.js";
import {
  CustomerPurchaseRequest,
  CustomerPurchaseRequestItem,
} from "./customerPurchaseRequestModel.js";

Category.hasMany(Product, {
  foreignKey: "category_id",
  as: "products",
});
Product.belongsTo(Category, {
  foreignKey: "category_id",
  as: "category",
});
User.hasMany(Sale, {
  foreignKey: "user_id",
  as: "sales",
});
Sale.belongsTo(User, {
  foreignKey: "user_id",
  as: "cashier",
});
User.hasMany(Sale, {
  foreignKey: "customer_id",
  as: "purchases",
});
Sale.belongsTo(User, {
  foreignKey: "customer_id",
  as: "customer",
});

User.hasMany(CustomerPurchaseRequest, {
  foreignKey: "customer_id",
  as: "customerPurchaseRequests",
});
CustomerPurchaseRequest.belongsTo(User, {
  foreignKey: "customer_id",
  as: "customer",
});
CustomerPurchaseRequest.belongsTo(User, {
  foreignKey: "claimed_by",
  as: "cashier",
});
CustomerPurchaseRequest.hasMany(CustomerPurchaseRequestItem, {
  foreignKey: "request_id",
  as: "items",
  onDelete: "CASCADE",
});
CustomerPurchaseRequestItem.belongsTo(CustomerPurchaseRequest, {
  foreignKey: "request_id",
  as: "request",
});
Product.hasMany(CustomerPurchaseRequestItem, {
  foreignKey: "product_id",
  as: "purchaseRequestItems",
});
CustomerPurchaseRequestItem.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product",
});
Sale.hasOne(CustomerPurchaseRequest, {
  foreignKey: "sale_id",
  as: "customerPurchaseRequest",
});
CustomerPurchaseRequest.belongsTo(Sale, {
  foreignKey: "sale_id",
  as: "sale",
});

Sale.hasMany(SaleDetail, {
  foreignKey: "sale_id",
  as: "saleDetails",
  onDelete: "CASCADE",
});
SaleDetail.belongsTo(Sale, {
  foreignKey: "sale_id",
  as: "sale",
});

Product.hasMany(SaleDetail, {
  foreignKey: "product_id",
  as: "saleDetails",
});
SaleDetail.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product",
});

Product.hasMany(StockMovement, {
  foreignKey: "product_id",
  as: "stockMovements",
});
StockMovement.belongsTo(Product, {
  foreignKey: "product_id",
  as: "product",
});

User.hasMany(StockMovement, {
  foreignKey: "user_id",
  as: "stockMovements",
});
StockMovement.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
});

User.hasMany(AuditLog, {
  foreignKey: "user_id",
  as: "auditLogs",
});
AuditLog.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
});

export {
  sequelize,
  User,
  Category,
  Product,
  Sale,
  SaleDetail,
  StockMovement,
  AuditLog,
  CustomerPurchaseRequest,
  CustomerPurchaseRequestItem,
};
