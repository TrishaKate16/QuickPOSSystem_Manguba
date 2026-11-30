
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
    
import express from "express";
const router = express.Router();
import { User } from "../models/index.js";

import {
  dashboardPage,
  loginPage,
  loginUser,
  registerPage,
  registerUser,
  logoutUser,
  getPosProducts,
  createPosProduct,
  updatePosProduct,
  deletePosProduct,
  createPosCategory,
  updatePosCategory,
  deletePosCategory,
  getPosCustomers,
  getPosProduct,
} from "../controllers/authController.js";
import { createUser, getUsers, updateUser, userManagementPage } from "../controllers/userController.js";
import { productManagementPage } from "../controllers/productController.js";
import { getAuditLogs } from "../controllers/auditController.js";
import {
  completeSale,
  getAdminReport,
  getSaleReceipt,
  getSales,
  getStaffActivities,
  cancelSale,
} from "../controllers/salesController.js";
import {
  claimPurchaseRequest,
  createPurchaseRequest,
  getCashierPurchaseRequests,
} from "../controllers/purchaseRequestController.js";
import { uploadProductImage } from "../middleware/productImageUpload.js";

const requireRoles = (roles) => async (req, res, next) => {
  if (!req.session.userId) return res.redirect("/login");

  try {
    const user = await User.findByPk(req.session.userId);
    if (!user || user.account_status !== "active") {
      return req.session.destroy((error) => {
        if (error) return next(error);
        res.clearCookie("connect.sid");
        return res.redirect("/login");
      });
    }

    req.user = user;
    req.session.username = user.username;
    req.session.role = user.role;
    if (!roles.includes(user.role)) {
      return res.status(403).json({ message: "Access denied" });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

const requireAuth = requireRoles(["Administrator", "Cashier", "Staff", "Customer"]);
const requireAdmin = requireRoles(["Administrator"]);
const requireCashier = requireRoles(["Administrator", "Cashier"]);
const requireCustomer = requireRoles(["Customer"]);
const requireSalesHistory = requireRoles(["Administrator", "Cashier", "Customer"]);
const requireStaffActivities = requireRoles(["Administrator", "Staff"]);

router.get("/", (req, res) => {
  if (req.session.userId) return res.redirect("/dashboard");
  return res.redirect("/login");
});
router.get("/login", loginPage);
router.post("/login", loginUser);
router.get("/register", registerPage);
router.post("/register", registerUser);
router.post("/logout", logoutUser);
router.get("/dashboard", requireAuth, dashboardPage);
router.get("/products", requireAdmin, productManagementPage);
router.get("/users", requireAdmin, userManagementPage);
router.get("/api/pos/products", requireAuth, getPosProducts);
router.get("/api/pos/products/:productId", requireAuth, getPosProduct);
router.get("/api/pos/customers", requireCashier, getPosCustomers);
router.get("/api/pos/sales", requireSalesHistory, getSales);
router.get("/api/pos/sales/:saleId/receipt", requireSalesHistory, getSaleReceipt);
router.post("/api/pos/sales", requireCashier, completeSale);
router.post("/api/customer/purchase-requests", requireCustomer, createPurchaseRequest);
router.get("/api/cashier/purchase-requests", requireCashier, getCashierPurchaseRequests);
router.post("/api/cashier/purchase-requests/:requestId/claim", requireCashier, claimPurchaseRequest);
router.get("/api/admin/reports", requireAdmin, getAdminReport);
router.get("/api/admin/audit", requireAdmin, getAuditLogs);
router.post("/api/admin/sales/:saleId/cancel", requireAdmin, cancelSale);
router.get("/api/admin/users", requireAdmin, getUsers);
router.post("/api/admin/users", requireAdmin, createUser);
router.put("/api/admin/users/:userId", requireAdmin, updateUser);
router.get("/api/staff/activities", requireStaffActivities, getStaffActivities);
router.post("/api/pos/products", requireAdmin, uploadProductImage, createPosProduct);
router.put("/api/pos/products/:productId", requireAdmin, uploadProductImage, updatePosProduct);
router.delete("/api/pos/products/:productId", requireAdmin, deletePosProduct);
router.post("/api/pos/categories", requireAdmin, createPosCategory);
router.put("/api/pos/categories/:categoryId", requireAdmin, updatePosCategory);
router.delete("/api/pos/categories/:categoryId", requireAdmin, deletePosCategory);

export default router;
