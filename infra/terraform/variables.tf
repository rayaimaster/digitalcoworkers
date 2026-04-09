variable "name_prefix" {
  type        = string
  description = "Short prefix used to derive resource names."
  default     = "entclaw"
}

variable "location" {
  type        = string
  description = "Primary Azure region for the deployment."
  default     = "canadacentral"
}

variable "tags" {
  type        = map(string)
  description = "Tags applied to generated resource definitions."
  default     = {
    workload = "entclaw"
    env      = "dev"
  }
}

