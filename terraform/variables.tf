variable "project_id" {
  type        = string
  description = "The GCP Project ID to deploy resources into"
  default     = "yuyun2025"
}

variable "region" {
  type        = string
  description = "The region to deploy Cloud Run and Artifact Registry"
  default     = "us-central1"
}

variable "service_name" {
  type        = string
  description = "The name of the Cloud Run service"
  default     = "ekyc-live-agent"
}
