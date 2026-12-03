terraform {
  required_version = ">= 1.6"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}

locals {
  tags = {
    managed_by = "vimaka"
    owner      = var.owner
    expires_at = tostring(var.expires_epoch)
  }
}

resource "azurerm_network_interface" "lab" {
  name                = "${var.name}-nic"
  location            = var.location
  resource_group_name = var.resource_group
  tags                = local.tags
  ip_configuration {
    name                          = "private"
    subnet_id                     = var.subnet_id
    private_ip_address_allocation = "Dynamic"
  }
}

resource "azurerm_linux_virtual_machine" "lab" {
  count                           = var.os == "linux" ? 1 : 0
  name                            = var.name
  resource_group_name             = var.resource_group
  location                        = var.location
  size                            = var.vm_size
  admin_username                  = var.admin_username
  disable_password_authentication = true
  network_interface_ids           = [azurerm_network_interface.lab.id]
  source_image_id                 = var.image_id
  tags                            = local.tags

  admin_ssh_key {
    username   = var.admin_username
    public_key = var.linux_ssh_public_key
  }
  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
  }
  lifecycle {
    precondition {
      condition     = length(trimspace(var.linux_ssh_public_key)) > 0
      error_message = "Forneça uma chave pública SSH para Linux."
    }
  }
}

resource "azurerm_windows_virtual_machine" "lab" {
  count                 = var.os == "windows" ? 1 : 0
  name                  = var.name
  resource_group_name   = var.resource_group
  location              = var.location
  size                  = var.vm_size
  admin_username        = var.admin_username
  admin_password        = var.windows_admin_password
  network_interface_ids = [azurerm_network_interface.lab.id]
  source_image_id       = var.image_id
  tags                  = local.tags
  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
  }
  lifecycle {
    precondition {
      condition     = length(var.windows_admin_password) >= 16 && length(var.name) <= 15
      error_message = "Windows exige senha forte de pelo menos 16 caracteres e nome de até 15 caracteres."
    }
  }
}

output "instance_id" {
  value = one(concat(azurerm_linux_virtual_machine.lab[*].id, azurerm_windows_virtual_machine.lab[*].id))
}
