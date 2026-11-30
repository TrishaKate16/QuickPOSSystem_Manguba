
      /*
    MIT License
    
    Copyright (c) 2025 Christian I. Cabrera || XianFire Framework
    Mindoro State University - Philippines

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
    */
    
import bcrypt from "bcrypt";
import { unlink } from "node:fs/promises";
import { Op } from "sequelize";
import {
  User,
  Category,
  Product,
  SaleDetail,
  StockMovement,
  CustomerPurchaseRequestItem,
  AuditLog,
  sequelize,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";

export const initializeDatabase = async () => {
  try {
    await sequelize.authenticate();
    return true;
  } catch (error) {
    console.error("Database connection failed:", error);
    throw error;
  }
};

export const loginPage = (req, res) => {
  if (req.session.userId) return res.redirect("/dashboard");
  return res.render("login", {
    title: "Login",
    error_msg: res.locals.error_msg || [],
    success_msg: res.locals.success_msg || [],
  });
};
export const registerPage = (req, res) => {
  if (req.session.userId) return res.redirect("/dashboard");
  return res.render("register", {
    title: "Register",
    error_msg: res.locals.error_msg || [],
  });
};
export const forgotPasswordPage = (req, res) => res.render("forgotpassword", { title: "Forgot Password" });
export const dashboardPage = (req, res) => {
  res.render("dashboard", {
    title: "POS",
    role: req.session.role,
    username: req.session.username,
    isAdmin: req.session.role === "Administrator",
    inventoryStylesheet: req.session.role === "Administrator",
    isCashier: req.session.role === "Cashier",
    isStaff: req.session.role === "Staff",
    isCustomer: req.session.role === "Customer",
    success_msg: res.locals.success_msg || [],
  });
};

export const getPosProducts = async (req, res) => {
  try {
    const search = String(req.query.search || "").trim();
    const categoryId = req.query.category_id;
    const where = {};
    const role = req.session.role;
    const isAdmin = role === "Administrator";
    const canViewOutOfStock = ["Administrator", "Cashier", "Staff"].includes(role);
    if (!(req.query.include_out_of_stock === "1" && canViewOutOfStock)) {
      where.stock_quantity = { [Op.gt]: 0 };
    }
    if (!isAdmin || req.query.include_inactive !== "1") {
      where.is_active = true;
    }

    if (search) {
      where[Op.or] = [
        { product_name: { [Op.like]: `%${search}%` } },
        { barcode: { [Op.like]: `%${search}%` } },
        { sku: { [Op.like]: `%${search}%` } },
      ];
    }
    if (categoryId && categoryId !== "all") {
      const parsedCategoryId = Number(categoryId);
      if (!Number.isInteger(parsedCategoryId) || parsedCategoryId <= 0) {
        return res.status(400).json({ message: "Invalid category" });
      }
      where.category_id = parsedCategoryId;
    }

    const [categories, products] = await Promise.all([
      Category.findAll({ order: [["category_name", "ASC"]] }),
      Product.findAll({
        where,
        include: [
          { model: Category, as: "category" },
        ],
        order: [["product_name", "ASC"]],
      }),
    ]);

    return res.json({
      categories: categories.map((category) => ({
        category_id: category.category_id,
        category_name: category.category_name,
      })),
      products: products.map((product) => ({
        product_id: product.product_id,
        product_name: product.product_name,
        sku: product.sku,
        barcode: product.barcode,
        brand: product.brand,
        unit: product.unit,
        price: Number(product.price),
        stock_quantity: Number(product.stock_quantity),
        is_active: product.is_active,
        category_name: product.category?.category_name || "",
        category_id: product.category_id,
        ...(isAdmin ? {
          expiry_date: product.expiry_date,
        } : {}),
        image_url: product.image_url,
      })),
    });
  } catch (error) {
    console.error("Unable to load POS products:", error);
    return res.status(500).json({ message: "Unable to load products" });
  }
};

export const getPosProduct = async (req, res) => {
  try {
    const product = await Product.findByPk(req.params.productId, {
      include: [{ model: Category, as: "category" }],
    });
    if (!product) return res.status(404).json({ message: "Product not found" });
    if (req.session.role !== "Administrator" && !product.is_active) {
      return res.status(404).json({ message: "Product not found" });
    }
    if (req.session.role === "Customer" &&
        Number(product.stock_quantity) <= 0) {
      return res.status(404).json({ message: "Product is not available" });
    }

    return res.json({
      product: {
        product_id: product.product_id,
        product_name: product.product_name,
        sku: product.sku,
        barcode: product.barcode,
        brand: product.brand,
        unit: product.unit,
        price: Number(product.price),
        stock_quantity: Number(product.stock_quantity),
        category_id: product.category_id,
        category_name: product.category?.category_name || "",
        ...(req.session.role === "Administrator" ? {
          expiry_date: product.expiry_date,
        } : {}),
        image_url: product.image_url,
      },
    });
  } catch (error) {
    console.error("Unable to load product details:", error);
    return res.status(500).json({ message: "Unable to load product details" });
  }
};

export const getPosCustomers = async (_req, res) => {
  try {
    const customers = await User.findAll({
      where: { role: "Customer", account_status: "active" },
      attributes: ["user_id", "username", "name"],
      order: [["username", "ASC"]],
    });

    return res.json({
      customers: customers.map((customer) => ({
        customer_id: customer.user_id,
        username: customer.username,
        name: customer.name,
      })),
    });
  } catch (error) {
    console.error("Unable to load POS customers:", error);
    return res.status(500).json({ message: "Unable to load customers" });
  }
};

export const createPosCategory = async (req, res) => {
  let transaction;
  try {
    const categoryName = String(req.body.category_name || "").trim();
    if (!categoryName) return res.status(400).json({ message: "Category name is required" });

    transaction = await sequelize.transaction();
    const existing = await Category.findOne({ where: { category_name: categoryName }, transaction });
    if (existing) {
      await transaction.rollback();
      return res.status(400).json({ message: "Category already exists" });
    }

    const category = await Category.create({ category_name: categoryName }, { transaction });
    await recordAudit({
      userId: req.user.user_id,
      action: "category.created",
      description: `Created category "${category.category_name}"`,
      entityType: "category",
      entityId: category.category_id,
    }, { transaction });
    await transaction.commit();
    return res.status(201).json({
      category_id: category.category_id,
      category_name: category.category_name,
    });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back category creation:", rollbackError);
      }
    }
    console.error("Unable to create category:", error);
    return res.status(500).json({ message: "Unable to create category" });
  }
};

export const updatePosCategory = async (req, res) => {
  const categoryId = Number(req.params.categoryId);
  const categoryName = String(req.body.category_name || "").trim();
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return res.status(400).json({ message: "Invalid category" });
  }
  if (!categoryName) return res.status(400).json({ message: "Category name is required" });

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const category = await Category.findByPk(categoryId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!category) {
      await transaction.rollback();
      return res.status(404).json({ message: "Category not found" });
    }
    const duplicate = await Category.findOne({
      where: {
        category_name: categoryName,
        category_id: { [Op.ne]: categoryId },
      },
      transaction,
    });
    if (duplicate) {
      await transaction.rollback();
      return res.status(409).json({ message: "Category already exists" });
    }

    await category.update({ category_name: categoryName }, { transaction });
    await recordAudit({
      userId: req.user.user_id,
      action: "category.updated",
      description: `Renamed category to "${category.category_name}"`,
      entityType: "category",
      entityId: category.category_id,
    }, { transaction });
    await transaction.commit();
    return res.json({ message: "Category updated successfully" });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back category update:", rollbackError);
      }
    }
    console.error("Unable to update category:", error);
    return res.status(500).json({ message: "Unable to update category" });
  }
};

export const deletePosCategory = async (req, res) => {
  const categoryId = Number(req.params.categoryId);
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return res.status(400).json({ message: "Invalid category" });
  }

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const category = await Category.findByPk(categoryId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!category) {
      await transaction.rollback();
      return res.status(404).json({ message: "Category not found" });
    }
    await recordAudit({
      userId: req.user.user_id,
      action: "category.deleted",
      description: `Deleted category "${category.category_name}"`,
      entityType: "category",
      entityId: category.category_id,
    }, { transaction });
    await category.destroy({ transaction });
    await transaction.commit();
    return res.json({ message: "Category deleted successfully" });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back category deletion:", rollbackError);
      }
    }
    if (error.name === "SequelizeForeignKeyConstraintError") {
      return res.status(409).json({ message: "Category cannot be deleted while products use it" });
    }
    console.error("Unable to delete category:", error);
    return res.status(500).json({ message: "Unable to delete category" });
  }
};

const readProductInput = (body) => {
  const productName = String(body.product_name || "").trim();
  const categoryId = Number(body.category_id);
  const price = Number(body.price);
  const stockQuantity = Number(body.stock_quantity);
  const sku = String(body.sku || "").trim() || null;
  const barcode = String(body.barcode || "").trim();
  const brand = String(body.brand || "").trim();
  const expiryDate = String(body.expiry_date || "").trim();
  const unit = String(body.unit || "pcs").trim();
  const hasValidPrecision = (value) => Number(value.toFixed(2)) === value;
  const optionalFields = {};

  if (!productName) return { error: "Product name is required" };
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return { error: "Select a category" };
  }
  if (!Number.isFinite(price) || price < 0 || !hasValidPrecision(price)) {
    return { error: "Enter a valid price with up to 2 decimal places" };
  }
  if (!Number.isFinite(stockQuantity) || stockQuantity < 0 || !hasValidPrecision(stockQuantity)) {
    return { error: "Enter a valid stock quantity with up to 2 decimal places" };
  }
  if (!unit) return { error: "Unit is required" };
  if (!barcode) return { error: "Barcode is required" };
  if (barcode.length > 80) return { error: "Barcode must be 80 characters or fewer" };
  if (!brand) return { error: "Brand is required" };
  if (brand.length > 80) return { error: "Brand must be 80 characters or fewer" };
  if (!expiryDate) return { error: "Expiration date is required" };

  const parsedDate = new Date(`${expiryDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== expiryDate) {
    return { error: "Enter a valid expiry date" };
  }
  optionalFields.expiry_date = expiryDate;
  if (body.image_url !== undefined) {
    const imageUrl = String(body.image_url || "").trim();
    const isHttpUrl = /^https?:\/\/\S+$/i.test(imageUrl);
    const isRelativeUrl = !imageUrl.startsWith("//") &&
      !imageUrl.startsWith("\\") &&
      !/^[a-z][a-z0-9+.-]*:/i.test(imageUrl);
    if (imageUrl.length > 255 || (imageUrl && !isHttpUrl && !isRelativeUrl)) {
      return { error: "Enter a valid image URL or relative image path" };
    }
    optionalFields.image_url = imageUrl || null;
  }

  return {
    product: {
      product_name: productName,
      category_id: categoryId,
      price: price.toFixed(2),
      stock_quantity: stockQuantity.toFixed(2),
      sku,
      barcode,
      brand,
      unit,
      ...optionalFields,
      ...(body.is_active === undefined ? {} : { is_active: body.is_active === true || body.is_active === "true" }),
    },
  };
};

const removeUploadedProductImage = async (file) => {
  if (!file?.path) return;
  try {
    await unlink(file.path);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Unable to remove unused product image:", error);
    }
  }
};

export const createPosProduct = async (req, res) => {
  let transaction;
  let keepUploadedImage = false;
  try {
    const input = readProductInput({
      ...req.body,
      ...(req.file ? { image_url: `/uploads/products/${req.file.filename}` } : {}),
    });
    if (input.error) return res.status(400).json({ message: input.error });

    transaction = await sequelize.transaction();
    const category = await Category.findByPk(input.product.category_id, { transaction });
    if (!category) {
      await transaction.rollback();
      return res.status(400).json({ message: "Category does not exist" });
    }
    const product = await Product.create(input.product, { transaction });
    const initialStock = Number(product.stock_quantity);
    if (initialStock > 0) {
      await StockMovement.create({
        product_id: product.product_id,
        user_id: req.user.user_id,
        type: "stock_in",
        quantity: initialStock.toFixed(2),
        balance_after: initialStock.toFixed(2),
        note: "Initial stock",
      }, { transaction });
    }
    await recordAudit({
      userId: req.user.user_id,
      action: "product.created",
      description: `Created product "${product.product_name}" with ${initialStock} ${product.unit} in stock`,
      entityType: "product",
      entityId: product.product_id,
    }, { transaction });
    await transaction.commit();
    keepUploadedImage = Boolean(req.file);
    return res.status(201).json({ message: "Product added successfully", product_id: product.product_id });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back failed product creation:", rollbackError);
      }
    }
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ message: "SKU is already in use" });
    }
    console.error("Unable to add product:", error);
    return res.status(500).json({ message: "Unable to add product" });
  } finally {
    if (req.file && !keepUploadedImage) await removeUploadedProductImage(req.file);
  }
};

export const updatePosProduct = async (req, res) => {
  let transaction;
  let keepUploadedImage = false;
  try {
    const input = readProductInput({
      ...req.body,
      ...(req.file ? { image_url: `/uploads/products/${req.file.filename}` } : {}),
    });
    if (input.error) return res.status(400).json({ message: input.error });

    transaction = await sequelize.transaction();
    const product = await Product.findByPk(req.params.productId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!product) {
      await transaction.rollback();
      return res.status(404).json({ message: "Product not found" });
    }

    const category = await Category.findByPk(input.product.category_id, { transaction });
    if (!category) {
      await transaction.rollback();
      return res.status(400).json({ message: "Category does not exist" });
    }
    const previousStock = Number(product.stock_quantity);
    const nextStock = Number(input.product.stock_quantity);
    await product.update(input.product, { transaction });
    if (previousStock !== nextStock) {
      await StockMovement.create({
        product_id: product.product_id,
        user_id: req.user.user_id,
        type: nextStock > previousStock ? "stock_in" : "stock_out",
        quantity: Math.abs(nextStock - previousStock).toFixed(2),
        balance_after: nextStock.toFixed(2),
        note: "Manual stock adjustment",
      }, { transaction });
      await recordAudit({
        userId: req.user.user_id,
        action: "inventory.stock_adjusted",
        description: `Adjusted "${product.product_name}" stock from ${previousStock} to ${nextStock} ${product.unit}`,
        entityType: "product",
        entityId: product.product_id,
      }, { transaction });
    }
    await recordAudit({
      userId: req.user.user_id,
      action: "product.updated",
      description: `Updated product "${product.product_name}"`,
      entityType: "product",
      entityId: product.product_id,
    }, { transaction });
    await transaction.commit();
    keepUploadedImage = Boolean(req.file);
    return res.json({ message: "Product updated successfully" });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back failed product update:", rollbackError);
      }
    }
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ message: "SKU is already in use" });
    }
    console.error("Unable to update product:", error);
    return res.status(500).json({ message: "Unable to update product" });
  } finally {
    if (req.file && !keepUploadedImage) await removeUploadedProductImage(req.file);
  }
};

export const deletePosProduct = async (req, res) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const product = await Product.findByPk(req.params.productId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!product) {
      await transaction.rollback();
      return res.status(404).json({ message: "Product not found" });
    }
    const [saleCount, movementCount, purchaseRequestCount] = await Promise.all([
      SaleDetail.count({ where: { product_id: product.product_id }, transaction }),
      StockMovement.count({ where: { product_id: product.product_id }, transaction }),
      CustomerPurchaseRequestItem.count({ where: { product_id: product.product_id }, transaction }),
    ]);
    if (saleCount || movementCount || purchaseRequestCount) {
      await product.update({ is_active: false }, { transaction });
      await recordAudit({
        userId: req.user.user_id,
        action: "product.archived",
        description: `Archived product "${product.product_name}"`,
        entityType: "product",
        entityId: product.product_id,
      }, { transaction });
      await transaction.commit();
      return res.json({
        message: "Product archived because it has transaction, order, or stock history",
        archived: true,
      });
    }
    await recordAudit({
      userId: req.user.user_id,
      action: "product.deleted",
      description: `Deleted product "${product.product_name}"`,
      entityType: "product",
      entityId: product.product_id,
    }, { transaction });
    await product.destroy({ transaction });
    await transaction.commit();
    return res.json({ message: "Product deleted successfully" });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back product deletion:", rollbackError);
      }
    }
    if (error.name === "SequelizeForeignKeyConstraintError") {
      return res.status(409).json({ message: "Product cannot be deleted because it is used in a sale or customer order" });
    }
    console.error("Unable to delete product:", error);
    return res.status(500).json({ message: "Unable to delete product" });
  }
};

export const createPosSale = async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  const amountPaid = Number(req.body.amount_paid);
  if (!items.length) {
    return res.status(400).json({ message: "Select at least one product" });
  }
  if (!Number.isFinite(amountPaid) || amountPaid < 0) {
    return res.status(400).json({ message: "Enter a valid payment amount" });
  }

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const cashier = await User.findByPk(req.session.userId, {
      transaction,
    });
    if (!cashier) throw new Error("The signed-in user no longer exists");

    const quantities = new Map();
    for (const item of items) {
      const productId = Number(item.product_id);
      const quantity = Number(item.quantity);
      if (!Number.isInteger(productId) || productId <= 0 ||
          !Number.isInteger(quantity) || quantity <= 0) {
        throw new Error("Invalid cart item");
      }
      quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    }

    let total = 0;
    const rows = [];

    for (const [productId, quantity] of quantities.entries()) {
      const product = await Product.findByPk(productId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!product) throw new Error("A selected product is no longer available");
      if (product.stock_quantity < quantity) {
        throw new Error(`Insufficient stock for ${product.product_name}`);
      }
      const price = Number(product.price);
      const subtotal = price * quantity;
      total += subtotal;
      rows.push({ product, quantity, price, subtotal });
    }

    if (amountPaid < total) {
      throw new Error(`Payment is insufficient. Total due: ₱${total.toFixed(2)}`);
    }

    const sale = await Sale.create({
      user_id: cashier.user_id,
      sale_date: new Date(),
      total_amount: total.toFixed(2),
      amount_paid: amountPaid.toFixed(2),
      change_amount: (amountPaid - total).toFixed(2),
    }, { transaction });

    for (const row of rows) {
      await SaleDetail.create({
        sale_id: sale.sale_id,
        product_id: row.product.product_id,
        quantity: row.quantity,
        unit_price: row.price.toFixed(2),
        subtotal: row.subtotal.toFixed(2),
      }, { transaction });

      await row.product.update({
        stock_quantity: row.product.stock_quantity - row.quantity,
      }, { transaction });
    }

    await transaction.commit();
    return res.status(201).json({
      message: "Sale completed successfully",
      sale: {
        transaction_number: `QP-${new Date().getFullYear()}-${String(sale.sale_id).padStart(6, "0")}`,
        sale_id: sale.sale_id,
        sale_date: sale.sale_date,
        cashier_name: cashier.username,
        total_amount: Number(sale.total_amount),
        amount_paid: Number(sale.amount_paid),
        change_amount: Number(sale.change_amount),
      },
      items: rows.map((row) => ({
        product_name: row.product.product_name,
        quantity: row.quantity,
        unit_price: row.price,
        subtotal: row.subtotal,
      })),
    });
  } catch (error) {
    if (transaction) await transaction.rollback();
    return res.status(400).json({ message: error.message || "Unable to process sale" });
  }
};

export const loginUser = async (req, res) => {
  try {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
    if (!username || !password) {
      req.flash("error_msg", "Enter your username and password");
      return res.redirect("/login");
    }

    const user = await User.findOne({ where: { username } });
    if (!user) {
      req.flash("error_msg", "User not found");
      return res.redirect("/login");
    }
    if (user.account_status !== "active") {
      req.flash("error_msg", "This account is deactivated");
      return res.redirect("/login");
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      req.flash("error_msg", "Incorrect password");
      return res.redirect("/login");
    }

    try {
      await new Promise((resolve, reject) => {
        req.session.regenerate((error) => error ? reject(error) : resolve());
      });
      req.session.userId = user.user_id;
      req.session.username = user.username;
      req.session.role = user.role;
    } catch (sessionError) {
      console.error("Unable to create authenticated session:", sessionError);
      return res.status(500).send("Unable to complete sign-in. Please try again.");
    }
    try {
      await AuditLog.create({
        user_id: user.user_id,
        action: "auth.login",
        description: `${user.username} signed in`,
        entity_type: "user",
        entity_id: user.user_id,
      });
    } catch (auditError) {
      console.error("Unable to record login audit event:", auditError);
    }
    try {
      req.flash("success_msg", "Logged in successfully");
      await new Promise((resolve, reject) => {
        req.session.save((error) => error ? reject(error) : resolve());
      });
    } catch (sessionError) {
      console.error("Unable to save authenticated session:", sessionError);
      return res.status(500).send("Unable to complete sign-in. Please try again.");
    }
    return res.redirect("/dashboard");
  } catch (error) {
    console.error("Login failed:", error);
    req.flash("error_msg", "Unable to log in");
    return res.redirect("/login");
  }
};

export const registerUser = async (req, res) => {
  try {
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
    const name = String(req.body.name || "").trim() || null;
    const email = String(req.body.email || "").trim().toLowerCase() || null;
    if (!username || password.length < 6) {
      req.flash("error_msg", "Enter a username and a password with at least 6 characters");
      return res.redirect("/register");
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      req.flash("error_msg", "Enter a valid email address");
      return res.redirect("/register");
    }

    const existingUser = await User.findOne({
      where: email ? { [Op.or]: [{ username }, { email }] } : { username },
    });
    if (existingUser) {
      req.flash("error_msg", "Username or email already exists");
      return res.redirect("/register");
    }

    const hashed = await bcrypt.hash(password, 10);
    await User.create({
      username,
      password: hashed,
      name,
      email,
      role: "Customer",
    });

    req.flash("success_msg", "Account created successfully. Please sign in.");
    return res.redirect("/login");
  } catch (error) {
    console.error("Registration failed:", error);
    req.flash(
      "error_msg",
      error.name === "SequelizeUniqueConstraintError"
        ? "Username or email already exists"
        : "Unable to create account"
    );
    return res.redirect("/register");
  }
};

export const logoutUser = async (req, res) => {
  const userId = req.session.userId;
  const username = req.session.username;
  try {
    if (userId) {
      await AuditLog.create({
        user_id: userId,
        action: "auth.logout",
        description: `${username || "User"} signed out`,
        entity_type: "user",
        entity_id: userId,
      });
    }
  } catch (error) {
    console.error("Unable to record logout audit event:", error);
  }
  req.session.destroy((error) => {
    if (error) {
      console.error("Unable to destroy user session:", error);
      return res.status(500).send("Unable to log out");
    }
    return res.redirect("/login");
  });
};
