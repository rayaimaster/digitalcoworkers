output "platform_blueprint" {
  value = {
    aks      = module.aks
    postgres = module.postgres
    redis    = module.redis
    nats     = module.nats
    storage  = module.storage
    identity = module.identity
  }
}

