require "json"
require "net/http"
require "uri"
require "time"

# Stores Rails arbitration audit records in Turso (libSQL HTTP API).
# Exposes the small ActiveRecord-compatible surface used by admin controllers.
class TursoAuditLog
  def self.enabled?
    !ENV["TURSO_DATABASE_URL"].to_s.empty? && !ENV["TURSO_AUTH_TOKEN"].to_s.empty?
  end

  def self.endpoint
    base = ENV.fetch("TURSO_DATABASE_URL").sub(/\Alibsql:\/\//, "https://")
    "#{base.chomp("/")}/v2/pipeline"
  end

  def self.token
    ENV.fetch("TURSO_AUTH_TOKEN")
  end

  def self.pipeline(stmts)
    uri = URI.parse(endpoint)
    req = Net::HTTP::Post.new(uri)
    req["Authorization"] = "Bearer #{token}"
    req["Content-Type"] = "application/json"
    requests = stmts.map { |sql, args| { type: "execute", stmt: { sql: sql, args: args } } }
    req.body = JSON.generate({ requests: requests })
    res = nil
    last_error = nil
    8.times do |attempt|
      begin
        res = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 15, read_timeout: 30) do |http|
          http.request(req)
        end
        break
      rescue SocketError, Errno::EAI_AGAIN, Net::OpenTimeout, StandardError => e
        last_error = e
        sleep(0.5 * (attempt + 1))
      end
    end
    raise last_error if res.nil?
    raise "Turso HTTP #{res.code}: #{res.body.to_s[0, 240]}" unless res.code.to_i < 400

    parsed = JSON.parse(res.body)
    results = parsed.fetch("results", [])
    results.each do |r|
      raise "Turso SQL error: #{r.dig('error', 'message')}" if r["type"] == "error"
    end
    results
  end

  def self.text(value)
    { type: "text", value: value.to_s }
  end

  def self.ensure_table
    @table_ready ||= begin
      pipeline([[
        "CREATE TABLE IF NOT EXISTS audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_email TEXT NOT NULL, action TEXT NOT NULL, escrow_id TEXT, escrow_reference TEXT, resolution TEXT, note TEXT, metadata TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
        []
      ]])
      true
    end
  end

  def self.create!(attrs)
    ensure_table
    now = Time.now.utc.iso8601(6)
    metadata = attrs[:metadata].is_a?(String) ? attrs[:metadata] : JSON.generate(attrs[:metadata] || {})
    values = [
      attrs[:admin_email].to_s,
      attrs[:action].to_s,
      attrs[:escrow_id],
      attrs[:escrow_reference],
      attrs[:resolution],
      attrs[:note],
      metadata,
      now,
      now
    ]
    args = [values.first, values[1]] + values[2..].map { |v| v.nil? ? { type: "null" } : text(v) }
    sql = "INSERT INTO audit_logs (admin_email, action, escrow_id, escrow_reference, resolution, note, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    pipeline([[sql, args]])
    new(
      "admin_email" => values[0], "action" => values[1], "escrow_id" => values[2],
      "escrow_reference" => values[3], "resolution" => values[4], "note" => values[5],
      "metadata" => metadata, "created_at" => now, "updated_at" => now
    )
  end

  def self.order(field)
    Relation.new(field)
  end

  class Relation
    ALLOWED_COLUMNS = %w[created_at id admin_email action escrow_id resolution].freeze

    def initialize(order_arg)
      if order_arg.is_a?(Hash)
        field, direction = order_arg.first
        @field = field.to_s
        @direction = direction.to_s.casecmp("asc").zero? ? "ASC" : "DESC"
      else
        @field = order_arg.to_s
        @direction = "DESC"
      end
      @field = "created_at" unless ALLOWED_COLUMNS.include?(@field)
      @limit_value = nil
    end

    def limit(n)
      @limit_value = n.to_i
      self
    end

    def to_a
      TursoAuditLog.ensure_table
      sql = "SELECT * FROM audit_logs ORDER BY #{@field} #{@direction}"
      sql += " LIMIT #{@limit_value}" if @limit_value
      res = TursoAuditLog.pipeline([[sql, []]])
      cols = res.dig(0, "response", "result", "cols") || []
      rows = res.dig(0, "response", "result", "rows") || []
      rows.map do |row|
        attrs = {}
        cols.each_with_index do |col, i|
          attrs[col["name"]] = row[i]["value"]
        end
        TursoAuditLog.new(attrs)
      end
    end

    def as_json(*)
      to_a.map(&:as_json)
    end
  end

  attr_reader :attributes

  def initialize(attributes)
    @attributes = attributes
  end

  def as_json(*)
    m = @attributes["metadata"]
    @attributes.merge("metadata" => (m.is_a?(String) ? (JSON.parse(m) rescue m) : m))
  end

  def method_missing(name, *args)
    key = name.to_s
    return @attributes[key] if @attributes.key?(key)
    super
  end

  def respond_to_missing?(name, include_private = false)
    @attributes.key?(name.to_s) || super
  end
end
