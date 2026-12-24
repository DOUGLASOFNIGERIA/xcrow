module Admin
  class AuditController < ApplicationController
    def index
      logs = AuditLog.order(created_at: :desc).limit(100)
      render json: { logs: logs.as_json }
    end
  end
end
