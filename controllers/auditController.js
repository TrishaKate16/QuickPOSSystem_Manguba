import { Op } from "sequelize";
import { AuditLog, User } from "../models/index.js";

const parseDate = (value, field, endOfDay = false) => {
  if (!value) return null;
  const parsed = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value) {
    const error = new Error(`Invalid ${field} date`);
    error.status = 400;
    throw error;
  }
  return parsed;
};

export const getAuditLogs = async (req, res) => {
  try {
    const where = {};
    const search = String(req.query.search || "").trim();
    const action = String(req.query.action || "").trim();
    const from = parseDate(String(req.query.from || ""), "from");
    const to = parseDate(String(req.query.to || ""), "to", true);
    if (action) where.action = action;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt[Op.gte] = from;
      if (to) where.createdAt[Op.lte] = to;
    }
    if (search) {
      where[Op.or] = [
        { action: { [Op.like]: `%${search}%` } },
        { description: { [Op.like]: `%${search}%` } },
        { entity_type: { [Op.like]: `%${search}%` } },
        { entity_id: { [Op.like]: `%${search}%` } },
        { "$user.username$": { [Op.like]: `%${search}%` } },
        { "$user.name$": { [Op.like]: `%${search}%` } },
      ];
    }

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 25, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const sortField = ["createdAt", "action", "entity_id"].includes(String(req.query.sort))
      ? String(req.query.sort)
      : "createdAt";
    const sortDirection = String(req.query.direction || "").toUpperCase() === "ASC" ? "ASC" : "DESC";
    const { count, rows } = await AuditLog.findAndCountAll({
      where,
      include: [{ model: User, as: "user", attributes: ["user_id", "username", "name"] }],
      order: [[sortField, sortDirection], ["audit_id", "DESC"]],
      limit,
      offset,
      distinct: true,
    });
    return res.json({
      audit_logs: rows.map((row) => ({
        audit_id: row.audit_id,
        user: row.user
          ? { user_id: row.user.user_id, username: row.user.username, name: row.user.name }
          : null,
        action: row.action,
        description: row.description,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        created_at: row.createdAt,
      })),
      pagination: { count, limit, offset },
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error("Unable to load audit trail:", error);
    return res.status(500).json({ message: "Unable to load audit trail" });
  }
};
