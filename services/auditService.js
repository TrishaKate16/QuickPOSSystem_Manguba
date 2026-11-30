import { AuditLog } from "../models/auditLogModel.js";

export const recordAudit = (event, options = {}) => AuditLog.create({
  user_id: event.userId || null,
  action: event.action,
  description: event.description,
  entity_type: event.entityType || null,
  entity_id: event.entityId === undefined || event.entityId === null
    ? null
    : String(event.entityId),
}, options);
