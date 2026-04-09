locals {
  app_registration_name = "${var.prefix}-portal"
  audience              = "api://${var.prefix}"
  redirect_uri          = "https://${var.prefix}.example.com/auth/callback"
}

