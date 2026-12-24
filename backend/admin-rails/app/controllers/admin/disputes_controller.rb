module Admin
  class DisputesController < ApplicationController
    def index
      data = Upstream.get(:core, '/internal/escrows', status: 'disputed')
      render json: { disputes: data['escrows'] || [], users: data['users'] || [] }
    end

    def show
      data = Upstream.get(:core, '/internal/escrows', status: 'disputed')
      dispute = (data['escrows'] || []).find { |e| e['id'] == params[:id] }
      return render json: { error: 'dispute not found' }, status: :not_found unless dispute

      render json: { dispute: dispute, users: data['users'] || [] }
    end

    def resolve
      resolution = params[:resolution].to_s
      unless %w[release refund].include?(resolution)
        return render json: { error: 'resolution must be release or refund' }, status: :unprocessable_entity
      end

      note = params[:note].to_s.strip
      result = Upstream.post(:core, "/internal/escrows/#{params[:id]}/resolve", {
        resolution: resolution,
        note: note,
        adminEmail: admin_email
      })

      AuditLog.create!(
        admin_email: admin_email,
        action: 'dispute.resolve',
        escrow_id: params[:id],
        escrow_reference: result['reference'],
        resolution: resolution,
        note: note.presence,
        metadata: { status: result['status'], amount: result['amount'], currency: result['currency'] }
      )

      render json: { escrow: result }
    rescue ActiveRecord::RecordInvalid => e
      render json: { error: e.message }, status: :unprocessable_entity
    end
  end
end
