module Admin
  class StatsController < ApplicationController
    def index
      core = Upstream.get(:core, '/internal/stats')
      ledger = Upstream.get(:ledger, '/internal/stats')
      render json: { core: core, ledger: ledger, generatedAt: Time.now.utc.iso8601 }
    end
  end
end
