ui = true
disable_mlock = true
cluster_addr = "http://openbao:8201"

listener "tcp" {
  address = "0.0.0.0:8200"
  cluster_address = "0.0.0.0:8201"
  tls_disable = true
}

storage "raft" {
  path = "/openbao/data"
  node_id = "openbao-1"
}

telemetry {
  disable_hostname = true
}

log_level = "info"
