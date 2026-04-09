module "aks" {
  source   = "./modules/aks"
  prefix   = var.name_prefix
  location = var.location
  tags     = var.tags
}

module "postgres" {
  source   = "./modules/postgres"
  prefix   = var.name_prefix
  location = var.location
  tags     = var.tags
}

module "redis" {
  source   = "./modules/redis"
  prefix   = var.name_prefix
  location = var.location
  tags     = var.tags
}

module "nats" {
  source   = "./modules/nats"
  prefix   = var.name_prefix
  location = var.location
  tags     = var.tags
}

module "storage" {
  source   = "./modules/storage"
  prefix   = var.name_prefix
  location = var.location
  tags     = var.tags
}

module "identity" {
  source   = "./modules/identity"
  prefix   = var.name_prefix
  location = var.location
  tags     = var.tags
}

