locals {
  account_name = "${replace(var.prefix, "-", "")}storage"
  container    = "kb-documents"
}

