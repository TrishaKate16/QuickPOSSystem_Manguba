import { Op } from "sequelize";
import {
  CustomerPurchaseRequest,
  CustomerPurchaseRequestItem,
  Product,
  User,
  sequelize,
} from "../models/index.js";

class PurchaseRequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const requestIncludes = [
  { model: User, as: "customer", attributes: ["user_id", "username", "name"] },
  {
    model: CustomerPurchaseRequestItem,
    as: "items",
    attributes: ["request_item_id", "product_id", "product_name", "unit", "quantity", "unit_price"],
    include: [{
      model: Product,
      as: "product",
      attributes: ["product_id", "is_active", "stock_quantity"],
    }],
  },
];

const serializeRequest = (request) => {
  const items = (request.items || []).map((item) => ({
    product_id: item.product_id,
    product_name: item.product_name,
    unit: item.unit,
    quantity: Number(item.quantity),
    unit_price: Number(item.unit_price),
    available: Boolean(item.product?.is_active) &&
      Number(item.product?.stock_quantity || 0) >= Number(item.quantity),
  }));
  const estimatedTotal = items.reduce(
    (total, item) => total + Math.round(item.unit_price * item.quantity * 100),
    0
  ) / 100;

  return {
    request_id: request.request_id,
    status: request.status,
    created_at: request.createdAt,
    customer: request.customer
      ? {
          user_id: request.customer.user_id,
          username: request.customer.username,
          name: request.customer.name,
        }
      : null,
    items,
    estimated_total: estimatedTotal,
  };
};

const parseItems = (inputItems) => {
  if (!Array.isArray(inputItems) || !inputItems.length || inputItems.length > 100) {
    throw new PurchaseRequestError("Select between 1 and 100 products");
  }

  const quantities = new Map();
  for (const item of inputItems) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new PurchaseRequestError("Cart items require a valid product and quantity");
    }
    const productId = Number(item.product_id);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(productId) || productId <= 0 ||
        !Number.isFinite(quantity) || quantity <= 0 ||
        quantity > 99999999.99 ||
        Number(quantity.toFixed(2)) !== quantity) {
      throw new PurchaseRequestError("Cart items require a valid product and quantity up to 2 decimal places");
    }
    const combined = Number(((quantities.get(productId) || 0) + quantity).toFixed(2));
    quantities.set(productId, combined);
  }
  return quantities;
};

export const createPurchaseRequest = async (req, res) => {
  let transaction;
  try {
    const quantities = parseItems(req.body.items);
    transaction = await sequelize.transaction();
    const rows = [];

    for (const [productId, quantity] of [...quantities].sort(([first], [second]) => first - second)) {
      const product = await Product.findByPk(productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product || !product.is_active) {
        throw new PurchaseRequestError("A selected product is no longer available", 409);
      }
      if (Number(product.stock_quantity) + 0.000001 < quantity) {
        throw new PurchaseRequestError(`Insufficient stock for ${product.product_name}`, 409);
      }
      rows.push({
        product_id: product.product_id,
        product_name: product.product_name,
        unit: product.unit,
        quantity: quantity.toFixed(2),
        unit_price: Number(product.price).toFixed(2),
      });
    }

    const request = await CustomerPurchaseRequest.create({
      customer_id: req.user.user_id,
      status: "pending",
    }, { transaction });
    await CustomerPurchaseRequestItem.bulkCreate(
      rows.map((row) => ({ ...row, request_id: request.request_id })),
      { transaction }
    );
    await transaction.commit();
    return res.status(201).json({
      message: "Order request sent to the cashier",
      request_id: request.request_id,
    });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back failed purchase request:", rollbackError);
      }
    }
    if (error instanceof PurchaseRequestError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Unable to create customer purchase request:", error);
    return res.status(500).json({ message: "Unable to send order to the cashier" });
  }
};

export const getCashierPurchaseRequests = async (req, res) => {
  try {
    const requests = await CustomerPurchaseRequest.findAll({
      where: {
        [Op.or]: [
          { status: "pending" },
          { status: "claimed", claimed_by: req.user.user_id },
        ],
      },
      include: requestIncludes,
      order: [["createdAt", "ASC"], ["request_id", "ASC"]],
    });
    return res.json({ requests: requests.map(serializeRequest) });
  } catch (error) {
    console.error("Unable to load customer purchase requests:", error);
    return res.status(500).json({ message: "Unable to load customer orders" });
  }
};

export const claimPurchaseRequest = async (req, res) => {
  const requestId = Number(req.params.requestId);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ message: "Invalid order request ID" });
  }

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const request = await CustomerPurchaseRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!request) throw new PurchaseRequestError("Customer order not found", 404);
    if (request.status === "completed") {
      throw new PurchaseRequestError("This customer order has already been completed", 409);
    }
    if (request.status === "claimed" && request.claimed_by !== req.user.user_id) {
      throw new PurchaseRequestError("This customer order is already being handled by another cashier", 409);
    }
    if (request.status === "pending") {
      await request.update({
        status: "claimed",
        claimed_by: req.user.user_id,
      }, { transaction });
    }
    await transaction.commit();

    const claimedRequest = await CustomerPurchaseRequest.findByPk(requestId, {
      include: requestIncludes,
    });
    return res.json({ request: serializeRequest(claimedRequest) });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back failed purchase request claim:", rollbackError);
      }
    }
    if (error instanceof PurchaseRequestError) {
      return res.status(error.status).json({ message: error.message });
    }
    console.error("Unable to claim customer purchase request:", error);
    return res.status(500).json({ message: "Unable to prepare customer order" });
  }
};
