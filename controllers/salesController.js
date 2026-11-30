import { Op, QueryTypes } from "sequelize";
import {
  Product,
  Sale,
  SaleDetail,
  StockMovement,
  User,
  CustomerPurchaseRequest,
  sequelize,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";

class SaleError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const transactionNumber = (saleId) =>
  `QP-${new Date().getFullYear()}-${String(saleId).padStart(6, "0")}`;

const toCents = (amount) => Math.round(Number(amount) * 100);
const toMoney = (cents) => (cents / 100).toFixed(2);

const readSaleDateRange = (query) => {
  const where = {};
  const dateRange = {};
  for (const [field, operator] of [["from", Op.gte], ["to", Op.lte]]) {
    const value = String(query[field] || "");
    if (!value) continue;
    const parsedDate = new Date(`${value}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== value) {
      throw new SaleError(`Invalid ${field} date`);
    }
    dateRange[operator] = new Date(`${value}T${field === "to" ? "23:59:59.999" : "00:00:00.000"}Z`);
  }
  if (Object.keys(dateRange).length) where.sale_date = dateRange;
  return where;
};

const saleInclude = [
  { model: User, as: "cashier", attributes: ["user_id", "username", "name"] },
  { model: User, as: "customer", attributes: ["user_id", "username", "name"] },
  {
    model: SaleDetail,
    as: "saleDetails",
    attributes: ["detail_id", "product_id", "quantity", "unit_price", "subtotal"],
    include: [{ model: Product, as: "product", attributes: ["product_id", "product_name", "unit"] }],
  },
];

const serializeSale = (sale) => ({
  sale_id: sale.sale_id,
  transaction_number: transactionNumber(sale.sale_id),
  sale_date: sale.sale_date,
  total_amount: Number(sale.total_amount),
  amount_paid: Number(sale.amount_paid),
  change_amount: Number(sale.change_amount),
  payment_method: sale.payment_method || "cash",
  status: sale.status || "completed",
  cashier: sale.cashier
    ? { user_id: sale.cashier.user_id, username: sale.cashier.username, name: sale.cashier.name }
    : null,
  customer: sale.customer
    ? { user_id: sale.customer.user_id, username: sale.customer.username, name: sale.customer.name }
    : null,
  items: (sale.saleDetails || []).map((detail) => ({
    product_id: detail.product_id,
    product_name: detail.product?.product_name || "Unavailable product",
    unit: detail.product?.unit || "pcs",
    quantity: Number(detail.quantity),
    unit_price: Number(detail.unit_price),
    subtotal: Number(detail.subtotal),
  })),
});

export const completeSale = async (req, res) => {
  const inputItems = Array.isArray(req.body.items) ? req.body.items : [];
  const amountPaid = Number(req.body.amount_paid);
  if (!inputItems.length) return res.status(400).json({ message: "Select at least one product" });
  if (!Number.isFinite(amountPaid) || amountPaid < 0 ||
      Number(amountPaid.toFixed(2)) !== amountPaid) {
    return res.status(400).json({ message: "Enter a valid payment amount" });
  }

  let transaction;
  try {
    const quantities = new Map();
    for (const item of inputItems) {
      const productId = Number(item.product_id);
      const quantity = Number(item.quantity);
      if (!Number.isInteger(productId) || productId <= 0 ||
          !Number.isFinite(quantity) || quantity <= 0 ||
          Number(quantity.toFixed(2)) !== quantity) {
        throw new SaleError("Cart items require a valid product and quantity up to 2 decimal places");
      }
      const combined = Number(((quantities.get(productId) || 0) + quantity).toFixed(2));
      quantities.set(productId, combined);
    }

    const customerIdValue = req.body.customer_id;
    const customerId = customerIdValue === undefined || customerIdValue === null || customerIdValue === ""
      ? null
      : Number(customerIdValue);
    if (customerId !== null && (!Number.isInteger(customerId) || customerId <= 0)) {
      throw new SaleError("Select a valid customer");
    }

    transaction = await sequelize.transaction();
    const purchaseRequestIdValue = req.body.purchase_request_id;
    const purchaseRequestId = purchaseRequestIdValue === undefined ||
      purchaseRequestIdValue === null || purchaseRequestIdValue === ""
      ? null
      : Number(purchaseRequestIdValue);
    if (purchaseRequestId !== null &&
        (!Number.isInteger(purchaseRequestId) || purchaseRequestId <= 0)) {
      throw new SaleError("Invalid customer order request");
    }

    let purchaseRequest = null;
    if (purchaseRequestId !== null) {
      purchaseRequest = await CustomerPurchaseRequest.findByPk(purchaseRequestId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!purchaseRequest || purchaseRequest.status !== "claimed" ||
          purchaseRequest.claimed_by !== req.user.user_id) {
        throw new SaleError("This customer order is no longer assigned to you", 409);
      }
      if (customerId !== purchaseRequest.customer_id) {
        throw new SaleError("Select the customer who submitted this order", 409);
      }
    }

    let customer = null;
    if (customerId !== null) {
      customer = await User.findOne({
        where: { user_id: customerId, role: "Customer", account_status: "active" },
        transaction,
      });
      if (!customer) throw new SaleError("Customer account is unavailable", 404);
    }

    const rows = [];
    let totalCents = 0;
    for (const [productId, quantity] of quantities) {
      const product = await Product.findByPk(productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product || !product.is_active) {
        throw new SaleError("A selected product is no longer available", 409);
      }
      if (product.unit === "pcs" && !Number.isInteger(quantity)) {
        throw new SaleError(`${product.product_name} must be sold in whole-number quantities`);
      }
      const stock = Number(product.stock_quantity);
      if (stock + 0.000001 < quantity) {
        throw new SaleError(`Insufficient stock for ${product.product_name}`, 409);
      }

      const unitPrice = Number(product.price);
      const subtotalCents = toCents(unitPrice * quantity);
      totalCents += subtotalCents;
      rows.push({ product, quantity, stock, unitPrice, subtotalCents });
    }

    const paidCents = toCents(amountPaid);
    if (paidCents < totalCents) {
      throw new SaleError(`Payment is insufficient. Total due: ₱${toMoney(totalCents)}`);
    }

    const paymentMethod = String(req.body.payment_method || "cash");
    if (!["cash", "card", "e_wallet"].includes(paymentMethod)) {
      throw new SaleError("Select a valid payment method");
    }

    const sale = await Sale.create({
      user_id: req.user.user_id,
      customer_id: customerId,
      sale_date: new Date(),
      total_amount: toMoney(totalCents),
      amount_paid: toMoney(paidCents),
      change_amount: toMoney(paidCents - totalCents),
      payment_method: paymentMethod,
      status: "completed",
    }, { transaction });

    for (const row of rows) {
      const balanceAfter = Number((row.stock - row.quantity).toFixed(2));
      await SaleDetail.create({
        sale_id: sale.sale_id,
        product_id: row.product.product_id,
        quantity: row.quantity.toFixed(2),
        unit_price: row.unitPrice.toFixed(2),
        subtotal: toMoney(row.subtotalCents),
      }, { transaction });
      await row.product.update({
        stock_quantity: balanceAfter.toFixed(2),
      }, { transaction });
      await StockMovement.create({
        product_id: row.product.product_id,
        user_id: req.user.user_id,
        type: "stock_out",
        quantity: row.quantity.toFixed(2),
        balance_after: balanceAfter.toFixed(2),
        note: `Sale ${transactionNumber(sale.sale_id)}`,
      }, { transaction });
    }

    if (purchaseRequest) {
      await purchaseRequest.update({
        status: "completed",
        sale_id: sale.sale_id,
      }, { transaction });
    }

    await recordAudit({
      userId: req.user.user_id,
      action: "sale.completed",
      description: `Completed sale ${transactionNumber(sale.sale_id)} for ₱${toMoney(totalCents)}`,
      entityType: "sale",
      entityId: sale.sale_id,
    }, { transaction });

    const completed = await Sale.findByPk(sale.sale_id, {
      transaction,
      include: saleInclude,
    });
    await transaction.commit();
    return res.status(201).json({
      message: "Sale completed successfully",
      sale: serializeSale(completed),
    });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back failed sale:", rollbackError);
      }
    }
    if (error instanceof SaleError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Unable to complete sale:", error);
    return res.status(500).json({ message: "Unable to complete sale" });
  }
};

export const getSales = async (req, res) => {
  try {
    const where = readSaleDateRange(req.query);
    if (req.user.role === "Cashier") where.user_id = req.user.user_id;
    if (req.user.role === "Customer") where.customer_id = req.user.user_id;
    const search = String(req.query.search || "").trim();
    const paymentMethod = String(req.query.payment_method || "").trim();
    const status = String(req.query.status || "").trim();
    if (paymentMethod && ["cash", "card", "e_wallet"].includes(paymentMethod)) {
      where.payment_method = paymentMethod;
    }
    if (status && ["completed", "cancelled"].includes(status)) where.status = status;
    if (search) {
      const searchFilters = [
        { "$cashier.username$": { [Op.like]: `%${search}%` } },
        { "$cashier.name$": { [Op.like]: `%${search}%` } },
        { "$customer.username$": { [Op.like]: `%${search}%` } },
        { "$customer.name$": { [Op.like]: `%${search}%` } },
        { "$saleDetails.product.product_name$": { [Op.like]: `%${search}%` } },
      ];
      const idSearch = search.match(/(?:QP-\d{4}-)?(\d+)$/i);
      if (idSearch) searchFilters.push({ sale_id: Number(idSearch[1]) });
      where[Op.and] = [...(where[Op.and] || []), { [Op.or]: searchFilters }];
    }

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const sortField = ["sale_date", "sale_id", "total_amount", "status"].includes(String(req.query.sort))
      ? String(req.query.sort)
      : "sale_date";
    const sortDirection = String(req.query.direction || "").toUpperCase() === "ASC" ? "ASC" : "DESC";
    const { count, rows } = await Sale.findAndCountAll({
      where,
      include: saleInclude,
      order: [[sortField, sortDirection], ["sale_id", "DESC"]],
      limit,
      offset,
      distinct: true,
    });
    return res.json({
      sales: rows.map(serializeSale),
      pagination: { count, limit, offset },
    });
  } catch (error) {
    if (error instanceof SaleError) return res.status(error.status).json({ message: error.message });
    console.error("Unable to load sales:", error);
    return res.status(500).json({ message: "Unable to load sales history" });
  }
};

export const cancelSale = async (req, res) => {
  const saleId = Number(req.params.saleId);
  if (!Number.isInteger(saleId) || saleId <= 0) {
    return res.status(400).json({ message: "Invalid sale ID" });
  }

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const sale = await Sale.findByPk(saleId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!sale) throw new SaleError("Sale not found", 404);
    if (sale.status === "cancelled") throw new SaleError("This sale is already cancelled", 409);

    const details = await SaleDetail.findAll({
      where: { sale_id: sale.sale_id },
      transaction,
      order: [["detail_id", "ASC"]],
    });
    for (const detail of details) {
      const product = await Product.findByPk(detail.product_id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) continue;
      const nextStock = Number((Number(product.stock_quantity) + Number(detail.quantity)).toFixed(2));
      await product.update({ stock_quantity: nextStock.toFixed(2) }, { transaction });
      await StockMovement.create({
        product_id: product.product_id,
        user_id: req.user.user_id,
        type: "stock_in",
        quantity: Number(detail.quantity).toFixed(2),
        balance_after: nextStock.toFixed(2),
        note: `Cancelled sale ${transactionNumber(sale.sale_id)}`,
      }, { transaction });
    }
    await sale.update({ status: "cancelled" }, { transaction });
    await recordAudit({
      userId: req.user.user_id,
      action: "sale.cancelled",
      description: `Cancelled sale ${transactionNumber(sale.sale_id)} and restored its stock`,
      entityType: "sale",
      entityId: sale.sale_id,
    }, { transaction });
    await transaction.commit();
    return res.json({ message: "Sale cancelled and stock restored" });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back sale cancellation:", rollbackError);
      }
    }
    if (error instanceof SaleError) return res.status(error.status).json({ message: error.message });
    console.error("Unable to cancel sale:", error);
    return res.status(500).json({ message: "Unable to cancel sale" });
  }
};

export const getSaleReceipt = async (req, res) => {
  const saleId = Number(req.params.saleId);
  if (!Number.isInteger(saleId) || saleId <= 0) {
    return res.status(400).json({ message: "Invalid sale ID" });
  }

  const where = { sale_id: saleId };
  if (req.user.role === "Cashier") where.user_id = req.user.user_id;
  if (req.user.role === "Customer") where.customer_id = req.user.user_id;
  try {
    const sale = await Sale.findOne({ where, include: saleInclude });
    if (!sale) return res.status(404).json({ message: "Receipt not found" });
    return res.json({ sale: serializeSale(sale) });
  } catch (error) {
    console.error("Unable to load sale receipt:", error);
    return res.status(500).json({ message: "Unable to load receipt" });
  }
};

export const getAdminReport = async (req, res) => {
  let dateFilter;
  try {
    const dateWhere = readSaleDateRange(req.query);
    dateFilter = [];
    const replacements = {};
    if (dateWhere.sale_date?.[Op.gte]) {
      dateFilter.push("s.sale_date >= :fromDate");
      replacements.fromDate = dateWhere.sale_date[Op.gte];
    }
    if (dateWhere.sale_date?.[Op.lte]) {
      dateFilter.push("s.sale_date <= :toDate");
      replacements.toDate = dateWhere.sale_date[Op.lte];
    }
    const whereSql = `WHERE s.status = 'completed'${dateFilter.length ? ` AND ${dateFilter.join(" AND ")}` : ""}`;
    const [summary, cashiers, bestSellers, dailySales, weeklySales, monthlySales] = await Promise.all([
      sequelize.query(
        `SELECT COUNT(*) AS transaction_count,
                COALESCE(SUM(s.total_amount), 0) AS total_sales,
                COALESCE(AVG(s.total_amount), 0) AS average_sale
         FROM sales s ${whereSql}`,
        { replacements, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT u.user_id, u.username, u.name, COUNT(s.sale_id) AS transaction_count,
                COALESCE(SUM(s.total_amount), 0) AS total_sales
         FROM sales s JOIN users u ON u.user_id = s.user_id ${whereSql}
         GROUP BY u.user_id, u.username, u.name
         ORDER BY total_sales DESC`,
        { replacements, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT p.product_id, p.product_name,
                COALESCE(SUM(sd.quantity), 0) AS units_sold,
                COALESCE(SUM(sd.subtotal), 0) AS sales_total
         FROM sale_details sd
         JOIN sales s ON s.sale_id = sd.sale_id
         JOIN products p ON p.product_id = sd.product_id
         ${whereSql}
         GROUP BY p.product_id, p.product_name
         ORDER BY sales_total DESC
         LIMIT 10`,
        { replacements, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT DATE(s.sale_date) AS sale_day, COUNT(*) AS transaction_count,
                COALESCE(SUM(s.total_amount), 0) AS total_sales
         FROM sales s ${whereSql}
         GROUP BY DATE(s.sale_date)
         ORDER BY sale_day DESC`,
        { replacements, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT YEARWEEK(s.sale_date, 3) AS sales_week,
                DATE_FORMAT(MIN(s.sale_date), '%x-W%v') AS week_label,
                COUNT(*) AS transaction_count,
                COALESCE(SUM(s.total_amount), 0) AS total_sales
         FROM sales s ${whereSql}
         GROUP BY YEARWEEK(s.sale_date, 3)
         ORDER BY sales_week DESC`,
        { replacements, type: QueryTypes.SELECT }
      ),
      sequelize.query(
        `SELECT DATE_FORMAT(s.sale_date, '%Y-%m') AS sales_month,
                COUNT(*) AS transaction_count,
                COALESCE(SUM(s.total_amount), 0) AS total_sales
         FROM sales s ${whereSql}
         GROUP BY DATE_FORMAT(s.sale_date, '%Y-%m')
         ORDER BY sales_month DESC`,
        { replacements, type: QueryTypes.SELECT }
      ),
    ]);

    return res.json({
      summary: {
        transaction_count: Number(summary[0]?.transaction_count || 0),
        total_sales: Number(summary[0]?.total_sales || 0),
        average_sale: Number(summary[0]?.average_sale || 0),
      },
      cashiers: cashiers.map((row) => ({
        user_id: row.user_id,
        username: row.username,
        name: row.name,
        transaction_count: Number(row.transaction_count),
        total_sales: Number(row.total_sales),
      })),
      best_sellers: bestSellers.map((row) => ({
        product_id: row.product_id,
        product_name: row.product_name,
        units_sold: Number(row.units_sold),
        sales_total: Number(row.sales_total),
      })),
      daily_sales: dailySales.map((row) => ({
        sale_day: row.sale_day,
        transaction_count: Number(row.transaction_count),
        total_sales: Number(row.total_sales),
      })),
      weekly_sales: weeklySales.map((row) => ({
        period: row.week_label,
        transaction_count: Number(row.transaction_count),
        total_sales: Number(row.total_sales),
      })),
      monthly_sales: monthlySales.map((row) => ({
        period: row.sales_month,
        transaction_count: Number(row.transaction_count),
        total_sales: Number(row.total_sales),
      })),
    });
  } catch (error) {
    if (error instanceof SaleError) return res.status(error.status).json({ message: error.message });
    console.error("Unable to generate sales report:", error);
    return res.status(500).json({ message: "Unable to generate sales report" });
  }
};

export const getStaffActivities = async (req, res) => {
  try {
    const where = req.user.role === "Staff" ? { user_id: req.user.user_id } : {};
    const movements = await StockMovement.findAll({
      where,
      include: [
        { model: Product, as: "product", attributes: ["product_id", "product_name", "unit"] },
        { model: User, as: "user", attributes: ["user_id", "username", "name"] },
      ],
      order: [["createdAt", "DESC"]],
      limit: 100,
    });
    return res.json({
      activities: movements.map((movement) => ({
        movement_id: movement.movement_id,
        type: movement.type,
        quantity: Number(movement.quantity),
        balance_after: Number(movement.balance_after),
        note: movement.note,
        created_at: movement.createdAt,
        product: movement.product
          ? {
              product_id: movement.product.product_id,
              product_name: movement.product.product_name,
              unit: movement.product.unit,
            }
          : null,
        user: movement.user
          ? {
              user_id: movement.user.user_id,
              username: movement.user.username,
              name: movement.user.name,
            }
          : null,
      })),
    });
  } catch (error) {
    console.error("Unable to load staff activities:", error);
    return res.status(500).json({ message: "Unable to load staff activities" });
  }
};
