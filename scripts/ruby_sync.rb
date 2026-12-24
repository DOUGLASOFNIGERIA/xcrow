# Force unbuffered STDOUT/STDERR for Rails running with piped output in containers.
$stdout.sync = true
$stderr.sync = true
