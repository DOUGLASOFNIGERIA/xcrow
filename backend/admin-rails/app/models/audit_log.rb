if TursoAuditLog.enabled?
  # Full state lives in Turso; keep the same constant name for controllers.
  AuditLog = TursoAuditLog
else
  class AuditLog < ApplicationRecord
    validates :admin_email, :action, presence: true
  end
end
