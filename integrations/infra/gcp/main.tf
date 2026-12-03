terraform {
  required_version = ">= 1.6"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 6.0, < 8.0"
    }
  }
}

provider "google" {
  project = var.project
  region  = var.region
  zone    = var.zone
}

resource "google_compute_instance" "lab" {
  name                      = var.name
  machine_type              = var.machine_type
  allow_stopping_for_update = false
  deletion_protection       = false

  labels = {
    managed_by = "vimaka"
    owner_id   = var.owner_id
    expires_at = tostring(var.expires_epoch)
    os         = var.os
  }

  boot_disk {
    auto_delete = true
    initialize_params {
      image = var.image
      size  = 60
      type  = "pd-balanced"
    }
  }
  network_interface {
    subnetwork = var.subnetwork
  }
  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }
  metadata = var.os == "linux" ? {
    enable-oslogin         = "TRUE"
    block-project-ssh-keys = "TRUE"
    } : {
    block-project-ssh-keys = "TRUE"
  }
}

output "instance_id" {
  value = google_compute_instance.lab.id
}
