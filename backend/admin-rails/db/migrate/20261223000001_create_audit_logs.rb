class CreateAuditLogs < ActiveRecord::Migration[8.1]
  def change
    create_table :audit_logs do |t|
      t.string :admin_email, null: false
      t.string :action, null: false
      t.string :escrow_id
      t.string :escrow_reference
      t.string :resolution
      t.text :note
      t.json :metadata
      t.timestamps
    end
    add_index :audit_logs, :created_at
  end
end
