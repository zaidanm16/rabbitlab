terraform {
  required_version = "= 1.14.7"
  backend "local" {}
  required_providers {
    linode = {
      source  = "linode/linode"
      version = "= 4.11.0"
    }
  }
}

provider "linode" {}

variable "kubernetes_minor" {
  type        = string
  description = "Minor versi LKE standar yang ditampilkan untuk akun dan lolos matriks kompatibilitas."
  validation {
    condition     = can(regex("^1\\.[0-9]+$", var.kubernetes_minor))
    error_message = "Gunakan versi minor berbentuk 1.xx."
  }
}

variable "worker_type" {
  type        = string
  description = "ID SKU dedicated 4 vCPU/8 GB Jakarta yang sudah diverifikasi (mis. g6-dedicated-4)."
  validation {
    condition     = can(regex("^g[0-9]+-dedicated-[0-9]+$", var.worker_type))
    error_message = "Pilih SKU dedicated yang tersedia dan sudah diverifikasi di akun."
  }
}

variable "operator_ipv4" {
  type = set(string)
  validation {
    condition     = alltrue([for ip in var.operator_ipv4 : can(cidrnetmask(ip)) && !endswith(ip, "/0")])
    error_message = "Masukkan CIDR IPv4 terbatas."
  }
}

variable "operator_ipv6" {
  type    = set(string)
  default = []
  validation {
    condition     = alltrue([for ip in var.operator_ipv6 : can(cidrhost(ip, 0)) && can(regex(":", ip)) && !endswith(ip, "/0")])
    error_message = "Masukkan CIDR IPv6 terbatas."
  }
}

variable "acl_enabled" {
  type        = bool
  default     = true
  description = "Aktifkan Control Plane ACL. Jika false, operator_ipv4/ipv6 boleh kosong."
}

variable "cluster_tags" {
  type    = set(string)
  default = ["rabbitlab"]
}

resource "linode_lke_cluster" "rabbitlab" {
  label       = "rabbitmq-lab"
  region      = "id-cgk"
  k8s_version = var.kubernetes_minor
  tags        = var.cluster_tags

  control_plane {
    high_availability = false
    acl {
      enabled = var.acl_enabled
      addresses {
        ipv4 = var.operator_ipv4
        ipv6 = var.operator_ipv6
      }
    }
  }

  pool {
    type  = var.worker_type
    count = 3
  }

  lifecycle {
    precondition {
      condition     = !var.acl_enabled || length(var.operator_ipv4) + length(var.operator_ipv6) > 0
      error_message = "ACL memerlukan minimal satu jaringan operator yang bisa menjangkau API."
    }
  }
}

output "cluster_id" {
  value = linode_lke_cluster.rabbitlab.id
}

output "api_endpoints" {
  value = linode_lke_cluster.rabbitlab.api_endpoints
}
