variable "subscription_id" { type = string }
variable "resource_group" { type = string }
variable "location" { type = string }
variable "subnet_id" { type = string }
variable "image_id" {
  type        = string
  description = "ID de uma imagem privada aprovada para o SO escolhido."
}
variable "name" { type = string }
variable "owner" { type = string }
variable "expires_epoch" { type = number }
variable "os" {
  type = string
  validation {
    condition     = contains(["linux", "windows"], var.os)
    error_message = "Escolha linux ou windows."
  }
}
variable "vm_size" {
  type    = string
  default = "Standard_D2s_v5"
}
variable "admin_username" {
  type    = string
  default = "labadmin"
}
variable "linux_ssh_public_key" {
  type    = string
  default = ""
}
variable "windows_admin_password" {
  type      = string
  sensitive = true
  default   = ""
}
