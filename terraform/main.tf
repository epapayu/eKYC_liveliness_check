terraform {
  required_version = ">= 1.3.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = ">= 4.50.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# 1. Enable required Google Cloud APIs
resource "google_project_service" "services" {
  for_each = toset([
    "run.googleapis.com",
    "aiplatform.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com"
  ])
  project            = var.project_id
  service            = each.key
  disable_on_destroy = false
}

# 2. Create Artifact Registry Repository for Docker Image
resource "google_artifact_registry_repository" "repo" {
  depends_on    = [google_project_service.services]
  location      = var.region
  repository_id = "ekyc-apps"
  description   = "Docker repository for eKYC Gemini Live app"
  format        = "DOCKER"
}

# 3. Create dedicated Service Account for the Cloud Run app
resource "google_service_account" "run_sa" {
  account_id   = "ekyc-live-run-sa"
  display_name = "eKYC Cloud Run Service Account"
}

# 4. Grant Service Account access to call Vertex AI (Gemini Live)
resource "google_project_iam_member" "vertex_user" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.run_sa.email}"
}

# 5. Build and Push Docker Image via Cloud Build (triggers when source code changes)
resource "null_resource" "build_image" {
  depends_on = [google_artifact_registry_repository.repo]
  
  triggers = {
    dockerfile_sha = filesha256("../Dockerfile")
    server_sha     = filesha256("../server.py")
  }

  provisioner "local-exec" {
    command = <<EOT
      gcloud builds submit --tag ${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/${var.service_name}:latest .. --project ${var.project_id}
    EOT
  }
}

# 6. Deploy Cloud Run Service
resource "google_cloud_run_v2_service" "ekyc_service" {
  name       = var.service_name
  location   = var.region
  depends_on = [null_resource.build_image, google_project_iam_member.vertex_user]

  template {
    service_account = google_service_account.run_sa.email
    
    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.repository_id}/${var.service_name}:latest"
      
      ports {
        container_port = 8080
      }

      resources {
        limits = {
          memory = "512Mi"
          cpu    = "1"
        }
      }
    }
  }
}

# 7. Make Cloud Run Service Publicly Accessible (Unauthenticated)
resource "google_cloud_run_v2_service_iam_member" "public_access" {
  name     = google_cloud_run_v2_service.ekyc_service.name
  location = google_cloud_run_v2_service.ekyc_service.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}
