variable "project" { type = string }
variable "region" { type = string }
variable "zone" { type = string }
variable "name" { type = string }
variable "subnetwork" { type = string }
variable "image" {
  type        = string
  description = "Self link da imagem Linux ou Windows aprovada e compatível com Shielded VM."
}
variable "owner_id" {
  type = string
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9_-]{0,62}$", var.owner_id))
    error_message = "Use um identificador de proprietário compatível com labels GCP."
  }
}
variable "expires_epoch" { type = number }
variable "os" {
  type = string
  validation {
    condition     = contains(["linux", "windows"], var.os)
    error_message = "Escolha linux ou windows."
  }
}
variable "machine_type" {
  type    = string
  default = "e2-standard-2"
}
