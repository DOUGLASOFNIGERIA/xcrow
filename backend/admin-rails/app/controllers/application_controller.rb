class ApplicationController < ActionController::API
  before_action :authenticate_internal!

  rescue_from Upstream::Error do |e|
    render json: { error: e.message }, status: :bad_gateway
  end

  private

  # The Go gateway is the only caller; it forwards the shared service key and
  # the authenticated admin's email after verifying the user's JWT.
  def authenticate_internal!
    provided = request.headers['X-Internal-Key'].to_s
    expected = ENV.fetch('XCROW_INTERNAL_KEY', 'xcrow-dev-internal-key')
    return if provided.present? && ActiveSupport::SecurityUtils.secure_compare(provided, expected)

    render json: { error: 'invalid service key' }, status: :unauthorized
  end

  def admin_email
    request.headers['X-Admin-Email'].presence || 'admin@xcrow.dev'
  end
end
