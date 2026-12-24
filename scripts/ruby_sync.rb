# Force unbuffered STDOUT/STDERR for Rails running with piped output in containers.
$stdout.sync = true
$stderr.sync = true

warn "[xcrow-rails] ruby_sync loaded pid=#{Process.pid} at=#{Time.now.utc.iso8601(3)}"
