import bcrypt from "bcrypt";
import { Op } from "sequelize";
import { User, sequelize } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";

const roles = ["Administrator", "Cashier", "Staff", "Customer"];
const statuses = ["active", "deactivated"];
const safeUserAttributes = [
  "user_id",
  "username",
  "name",
  "email",
  "role",
  "account_status",
  "createdAt",
];

const serializeUser = (user) => ({
  user_id: user.user_id,
  username: user.username,
  name: user.name,
  email: user.email,
  role: user.role,
  account_status: user.account_status,
  created_at: user.createdAt,
});

const reportUserError = (res, error, operation) => {
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({ message: "Username or email is already in use" });
  }
  if (error.name === "SequelizeValidationError") {
    return res.status(400).json({ message: error.errors[0]?.message || "Invalid user data" });
  }
  console.error(`${operation} failed:`, error);
  return res.status(500).json({ message: `Unable to ${operation}` });
};

export const userManagementPage = (req, res) => {
  return res.render("users", {
    title: "User Management",
    username: req.session.username,
    inventoryStylesheet: true,
  });
};

export const getUsers = async (_req, res) => {
  try {
    const users = await User.findAll({
      attributes: safeUserAttributes,
      order: [["username", "ASC"]],
    });
    return res.json({ users: users.map(serializeUser) });
  } catch (error) {
    return reportUserError(res, error, "load users");
  }
};

export const createUser = async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const role = String(req.body.role || "");
  const status = String(req.body.account_status || "active");
  const email = String(req.body.email || "").trim().toLowerCase() || null;
  const name = String(req.body.name || "").trim() || null;

  if (!username) return res.status(400).json({ message: "Username is required" });
  if (password.length < 8) {
    return res.status(400).json({ message: "Password must be at least 8 characters" });
  }
  if (!roles.includes(role)) return res.status(400).json({ message: "Select a valid role" });
  if (!statuses.includes(status)) return res.status(400).json({ message: "Select a valid account status" });

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const user = await User.create({
      username,
      password: await bcrypt.hash(password, 10),
      name,
      email,
      role,
      account_status: status,
    }, { transaction });
    await recordAudit({
      userId: req.user.user_id,
      action: "user.created",
      description: `Created ${role} account "${username}"`,
      entityType: "user",
      entityId: user.user_id,
    }, { transaction });
    await transaction.commit();
    return res.status(201).json({ message: "User created successfully", user: serializeUser(user) });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back user creation:", rollbackError);
      }
    }
    return reportUserError(res, error, "create user");
  }
};

export const updateUser = async (req, res) => {
  const userId = Number(req.params.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ message: "Invalid user ID" });
  }

  const username = String(req.body.username || "").trim();
  const role = String(req.body.role || "");
  const status = String(req.body.account_status || "");
  const email = String(req.body.email || "").trim().toLowerCase() || null;
  const name = String(req.body.name || "").trim() || null;
  const password = String(req.body.password || "");

  if (!username) return res.status(400).json({ message: "Username is required" });
  if (!roles.includes(role)) return res.status(400).json({ message: "Select a valid role" });
  if (!statuses.includes(status)) return res.status(400).json({ message: "Select a valid account status" });
  if (password && password.length < 8) {
    return res.status(400).json({ message: "Password must be at least 8 characters" });
  }

  let transaction;
  try {
    transaction = await sequelize.transaction();
    const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user) {
      await transaction.rollback();
      return res.status(404).json({ message: "User not found" });
    }

    if (
      user.user_id === req.user.user_id &&
      (role !== "Administrator" || status !== "active")
    ) {
      await transaction.rollback();
      return res.status(400).json({ message: "You cannot deactivate or change your own administrator role" });
    }

    if (user.role === "Administrator" && user.account_status === "active" &&
        (role !== "Administrator" || status !== "active")) {
      const otherActiveAdmins = await User.count({
        where: {
          role: "Administrator",
          account_status: "active",
          user_id: { [Op.ne]: user.user_id },
        },
        transaction,
      });
      if (!otherActiveAdmins) {
        await transaction.rollback();
        return res.status(400).json({ message: "The last active administrator cannot be deactivated or demoted" });
      }
    }

    const previousRole = user.role;
    const previousStatus = user.account_status;
    await user.update({
      username,
      name,
      email,
      role,
      account_status: status,
      ...(password ? { password: await bcrypt.hash(password, 10) } : {}),
    }, { transaction });
    await recordAudit({
      userId: req.user.user_id,
      action: "user.updated",
      description: `Updated account "${username}"${previousRole !== role ? `; role changed from ${previousRole} to ${role}` : ""}${previousStatus !== status ? `; status changed from ${previousStatus} to ${status}` : ""}`,
      entityType: "user",
      entityId: user.user_id,
    }, { transaction });
    await transaction.commit();
    return res.json({ message: "User updated successfully", user: serializeUser(user) });
  } catch (error) {
    if (transaction && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Unable to roll back user update:", rollbackError);
      }
    }
    return reportUserError(res, error, "update user");
  }
};
