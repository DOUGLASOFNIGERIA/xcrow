require 'net/http'
require 'json'
require 'uri'

# Thin HTTP client for the XCROW core (Go) and ledger (PHP) services.
module Upstream
  class Error < StandardError; end

  BASES = {
    core: ENV.fetch('XCROW_CORE_URL', 'http://127.0.0.1:8081'),
    ledger: ENV.fetch('XCROW_LEDGER_URL', 'http://127.0.0.1:8082')
  }.freeze

  module_function

  def get(service, path, params = {})
    uri = build(service, path, params)
    perform(uri, Net::HTTP::Get.new(uri))
  end

  def post(service, path, body = {})
    uri = build(service, path)
    request = Net::HTTP::Post.new(uri)
    request['Content-Type'] = 'application/json'
    request.body = JSON.generate(body)
    perform(uri, request)
  end

  def build(service, path, params = {})
    uri = URI.join(BASES.fetch(service), path)
    uri.query = URI.encode_www_form(params) unless params.empty?
    uri
  end

  def perform(uri, request)
    request['X-Internal-Key'] = ENV.fetch('XCROW_INTERNAL_KEY', 'xcrow-dev-internal-key')
    response = Net::HTTP.start(uri.host, uri.port, open_timeout: 3, read_timeout: 10) do |http|
      http.request(request)
    end
    payload = begin
      JSON.parse(response.body)
    rescue JSON::ParserError
      {}
    end
    unless response.is_a?(Net::HTTPSuccess)
      raise Error, payload['error'] || "upstream #{uri} returned #{response.code}"
    end

    payload
  rescue Errno::ECONNREFUSED, SocketError, Net::OpenTimeout, Net::ReadTimeout => e
    raise Error, "upstream unavailable: #{e.message}"
  end
end
